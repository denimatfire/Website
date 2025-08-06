const express = require('express');
const router = express.Router();
const { authenticate, verifyBikeOwnership, auditLog } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');
const User = require('../models/User');
const Bike = require('../models/Bike');
const cacheService = require('../services/cacheService');
const logger = require('../utils/logger');
const { homeValidation } = require('../validation/schemas');

/**
 * @swagger
 * /home/bike-status/{userId}:
 *   get:
 *     summary: Get bike connection status and basic info
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Bike status retrieved successfully
 */
router.get('/bike-status/:userId', 
  authenticate,
  async (req, res) => {
    try {
      const { userId } = req.params;
      
      // Verify user can access this data
      if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied',
          code: 'ACCESS_DENIED'
        });
      }

      // Check cache first
      const cacheKey = `bike_status:${userId}`;
      const cachedData = await cacheService.get(cacheKey);
      
      if (cachedData) {
        return res.json({
          success: true,
          data: cachedData,
          cached: true
        });
      }

      // Get user with bikes
      const user = await User.findById(userId).populate({
        path: 'bikes',
        select: 'model currentStatus vin otaStatus unreadAlertsCount',
        match: { isActive: true }
      });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found',
          code: 'USER_NOT_FOUND'
        });
      }

      const bikeStatusData = user.bikes.map(bike => ({
        bikeId: bike._id,
        vin: bike.vin,
        model: bike.model,
        status: {
          ignition: bike.currentStatus.ignition,
          connectionStatus: bike.currentStatus.connectionStatus,
          batteryLevel: bike.currentStatus.batteryLevel,
          fuelLevel: bike.currentStatus.fuelLevel,
          location: {
            latitude: bike.currentStatus.location.latitude,
            longitude: bike.currentStatus.location.longitude,
            lastUpdated: bike.currentStatus.location.lastUpdated
          },
          security: bike.currentStatus.security,
          lastPing: bike.telematicsUnit?.lastPing
        },
        otaStatus: bike.otaStatus,
        unreadAlerts: bike.unreadAlertsCount || 0,
        isConnected: bike.currentStatus.connectionStatus === 'connected'
      }));

      const responseData = {
        userId,
        bikes: bikeStatusData,
        totalBikes: bikeStatusData.length,
        connectedBikes: bikeStatusData.filter(b => b.isConnected).length,
        lastUpdated: new Date().toISOString()
      };

      // Cache for 30 seconds
      await cacheService.set(cacheKey, responseData, 30);

      res.json({
        success: true,
        data: responseData
      });

    } catch (error) {
      logger.logError('Error fetching bike status', error, { userId: req.params.userId });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch bike status',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /home/quick-action:
 *   post:
 *     summary: Execute quick actions like vacation mode, location sharing
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 */
router.post('/quick-action',
  authenticate,
  validateRequest(homeValidation.quickAction),
  auditLog('quick_action'),
  async (req, res) => {
    try {
      const { bikeId, action, data } = req.body;

      // Verify bike ownership
      const bike = await Bike.findOne({ 
        _id: bikeId, 
        userId: req.user._id, 
        isActive: true 
      });

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Bike not found or access denied',
          code: 'BIKE_NOT_FOUND'
        });
      }

      let result = {};

      switch (action) {
        case 'toggle_vacation_mode':
          bike.currentStatus.security.vacationMode = !bike.currentStatus.security.vacationMode;
          await bike.save();
          
          result = {
            action: 'vacation_mode_toggled',
            vacationMode: bike.currentStatus.security.vacationMode
          };

          logger.logBikeAction(
            'vacation_mode_toggle', 
            req.user._id, 
            bikeId, 
            { enabled: bike.currentStatus.security.vacationMode }
          );
          break;

        case 'toggle_extended_mode':
          bike.currentStatus.security.extendedMode = !bike.currentStatus.security.extendedMode;
          await bike.save();
          
          result = {
            action: 'extended_mode_toggled',
            extendedMode: bike.currentStatus.security.extendedMode
          };
          break;

        case 'lock_bike':
          bike.currentStatus.security.isLocked = true;
          await bike.save();
          
          result = {
            action: 'bike_locked',
            isLocked: true
          };

          logger.logBikeAction('bike_lock', req.user._id, bikeId);
          break;

        case 'unlock_bike':
          bike.currentStatus.security.isLocked = false;
          await bike.save();
          
          result = {
            action: 'bike_unlocked',
            isLocked: false
          };

          logger.logBikeAction('bike_unlock', req.user._id, bikeId);
          break;

        case 'share_live_location':
          // This would integrate with real-time service
          const shareToken = require('crypto').randomBytes(16).toString('hex');
          
          result = {
            action: 'location_share_started',
            shareToken,
            shareUrl: `${process.env.FRONTEND_URL}/share/location/${shareToken}`,
            expiresAt: new Date(Date.now() + (data.duration || 60) * 60 * 1000)
          };
          break;

        case 'trigger_horn':
          // This would send command to vehicle
          result = {
            action: 'horn_triggered',
            timestamp: new Date().toISOString()
          };

          logger.logBikeAction('horn_trigger', req.user._id, bikeId);
          break;

        case 'trigger_lights':
          // This would send command to vehicle
          result = {
            action: 'lights_triggered',
            timestamp: new Date().toISOString()
          };

          logger.logBikeAction('lights_trigger', req.user._id, bikeId);
          break;

        default:
          return res.status(400).json({
            success: false,
            message: 'Invalid action',
            code: 'INVALID_ACTION'
          });
      }

      // Clear related cache
      await cacheService.del(`bike_status:${req.user._id}`);

      res.json({
        success: true,
        data: result
      });

    } catch (error) {
      logger.logError('Error executing quick action', error, { 
        userId: req.user._id, 
        action: req.body.action 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to execute action',
        code: 'ACTION_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /home/alerts/{userId}:
 *   get:
 *     summary: Get user alerts (low fuel, harsh braking, etc.)
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 */
router.get('/alerts/:userId',
  authenticate,
  async (req, res) => {
    try {
      const { userId } = req.params;
      const { page = 1, limit = 20, severity, type, unreadOnly } = req.query;

      // Verify user can access this data
      if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied',
          code: 'ACCESS_DENIED'
        });
      }

      const skip = (page - 1) * limit;
      
      // Build aggregation pipeline
      const pipeline = [
        {
          $match: { 
            userId: require('mongoose').Types.ObjectId(userId),
            isActive: true 
          }
        },
        { $unwind: '$currentStatus.alerts' },
        {
          $match: {
            ...(severity && { 'currentStatus.alerts.severity': severity }),
            ...(type && { 'currentStatus.alerts.type': type }),
            ...(unreadOnly === 'true' && { 'currentStatus.alerts.isRead': false })
          }
        },
        {
          $project: {
            alert: '$currentStatus.alerts',
            bikeInfo: {
              _id: '$_id',
              vin: '$vin',
              model: '$model'
            }
          }
        },
        { $sort: { 'alert.createdAt': -1 } },
        {
          $facet: {
            alerts: [
              { $skip: skip },
              { $limit: parseInt(limit) }
            ],
            totalCount: [
              { $count: 'count' }
            ]
          }
        }
      ];

      const [result] = await Bike.aggregate(pipeline);
      const alerts = result.alerts || [];
      const totalCount = result.totalCount[0]?.count || 0;

      // Format alerts
      const formattedAlerts = alerts.map(item => ({
        ...item.alert,
        bike: item.bikeInfo
      }));

      res.json({
        success: true,
        data: {
          alerts: formattedAlerts,
          pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            totalCount,
            totalPages: Math.ceil(totalCount / limit),
            hasNext: page * limit < totalCount,
            hasPrev: page > 1
          }
        }
      });

    } catch (error) {
      logger.logError('Error fetching alerts', error, { userId: req.params.userId });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch alerts',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /home/alerts/{alertId}/read:
 *   patch:
 *     summary: Mark alert as read
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 */
router.patch('/alerts/:alertId/read',
  authenticate,
  async (req, res) => {
    try {
      const { alertId } = req.params;

      // Find bike with this alert
      const bike = await Bike.findOne({
        userId: req.user._id,
        'currentStatus.alerts._id': alertId
      });

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Alert not found',
          code: 'ALERT_NOT_FOUND'
        });
      }

      await bike.markAlertAsRead(alertId);

      // Clear cache
      await cacheService.del(`bike_status:${req.user._id}`);

      res.json({
        success: true,
        message: 'Alert marked as read'
      });

    } catch (error) {
      logger.logError('Error marking alert as read', error, { 
        userId: req.user._id, 
        alertId: req.params.alertId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to update alert',
        code: 'UPDATE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /home/ota-status/{bikeId}:
 *   get:
 *     summary: Check OTA update status for bike
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 */
router.get('/ota-status/:bikeId',
  authenticate,
  verifyBikeOwnership(),
  async (req, res) => {
    try {
      const { bikeId } = req.params;

      const bike = await Bike.findById(bikeId).select('otaStatus model');

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Bike not found',
          code: 'BIKE_NOT_FOUND'
        });
      }

      res.json({
        success: true,
        data: {
          bikeId,
          model: bike.model,
          otaStatus: bike.otaStatus
        }
      });

    } catch (error) {
      logger.logError('Error fetching OTA status', error, { 
        userId: req.user._id, 
        bikeId: req.params.bikeId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch OTA status',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /home/summary:
 *   get:
 *     summary: Get home dashboard summary
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 */
router.get('/summary',
  authenticate,
  async (req, res) => {
    try {
      const userId = req.user._id;

      // Check cache
      const cacheKey = `home_summary:${userId}`;
      const cachedData = await cacheService.get(cacheKey);
      
      if (cachedData) {
        return res.json({
          success: true,
          data: cachedData,
          cached: true
        });
      }

      // Get bikes with latest data
      const bikes = await Bike.find({ 
        userId, 
        isActive: true 
      }).select('model currentStatus otaStatus');

      // Calculate summary stats
      const summary = {
        totalBikes: bikes.length,
        connectedBikes: bikes.filter(b => b.currentStatus.connectionStatus === 'connected').length,
        unreadAlerts: bikes.reduce((sum, bike) => sum + (bike.unreadAlertsCount || 0), 0),
        bikesNeedingAttention: bikes.filter(bike => 
          bike.currentStatus.fuelLevel < 20 || 
          bike.currentStatus.batteryLevel < 20 ||
          bike.otaStatus.updateAvailable
        ).length,
        bikesWithOTAUpdates: bikes.filter(b => b.otaStatus.updateAvailable).length,
        averageFuelLevel: bikes.length > 0 
          ? Math.round(bikes.reduce((sum, bike) => sum + bike.currentStatus.fuelLevel, 0) / bikes.length)
          : 0,
        averageBatteryLevel: bikes.length > 0
          ? Math.round(bikes.reduce((sum, bike) => sum + bike.currentStatus.batteryLevel, 0) / bikes.length)
          : 0
      };

      // Cache for 60 seconds
      await cacheService.set(cacheKey, summary, 60);

      res.json({
        success: true,
        data: summary
      });

    } catch (error) {
      logger.logError('Error fetching home summary', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch summary',
        code: 'FETCH_ERROR'
      });
    }
  }
);

module.exports = router;