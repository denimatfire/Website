const Bike = require('../models/Bike');
const Alert = require('../models/Alert');
const User = require('../models/User');
const { cache } = require('../config/redis');
const logger = require('../config/logger');

/**
 * @desc    Get bike status for user's home dashboard
 * @route   GET /api/home/bike-status/:userId
 * @access  Private
 */
const getBikeStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    
    // Verify user access
    if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Try to get from cache first
    const cacheKey = `user:${userId}:bike-status`;
    let cachedStatus = await cache.get(cacheKey);
    
    if (cachedStatus) {
      return res.status(200).json({
        success: true,
        data: cachedStatus,
        cached: true
      });
    }

    // Get user's bikes with current status
    const bikes = await Bike.find({ 
      userId, 
      isActive: true 
    }).populate('currentStatus.alerts');

    if (!bikes || bikes.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No bikes found for this user'
      });
    }

    // Format bike status data
    const bikeStatusData = bikes.map(bike => ({
      bikeId: bike._id,
      model: bike.model,
      vin: bike.vin,
      status: {
        ignition: bike.currentStatus.ignition,
        fuelLevel: bike.currentStatus.fuelLevel,
        batteryLevel: bike.currentStatus.batteryLevel,
        connectionStatus: bike.currentStatus.connectionStatus,
        lastSeen: bike.currentStatus.lastSeen,
        location: bike.currentStatus.location,
        odometer: bike.currentStatus.odometer,
        alerts: bike.currentStatus.alerts.filter(alert => !alert.resolved).length
      },
      securitySettings: {
        vacationMode: bike.securitySettings.vacationMode.enabled,
        geofenceEnabled: bike.securitySettings.geofence.enabled,
        immobilizer: bike.securitySettings.immobilizer
      },
      serviceInfo: {
        isServiceDue: bike.isServiceDue(),
        nextServiceDue: bike.serviceInfo.nextServiceDue
      }
    }));

    const response = {
      userId,
      bikes: bikeStatusData,
      summary: {
        totalBikes: bikes.length,
        connectedBikes: bikes.filter(b => b.currentStatus.connectionStatus === 'connected').length,
        bikesWithAlerts: bikes.filter(b => b.currentStatus.alerts.some(a => !a.resolved)).length,
        bikesNeedingService: bikes.filter(b => b.isServiceDue()).length
      }
    };

    // Cache the response for 5 minutes
    await cache.set(cacheKey, response, 300);

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get bike status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bike status'
    });
  }
};

/**
 * @desc    Handle quick actions (vacation mode, location sharing, etc.)
 * @route   POST /api/home/quick-action
 * @access  Private
 */
const quickAction = async (req, res) => {
  try {
    const { action, bikeId, params } = req.body;
    const userId = req.user._id;

    // Validate bike ownership
    const bike = await Bike.findOne({ _id: bikeId, userId });
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found or access denied'
      });
    }

    let result = {};

    switch (action) {
      case 'toggle_vacation_mode':
        if (bike.securitySettings.vacationMode.enabled) {
          bike.securitySettings.vacationMode.enabled = false;
          result.message = 'Vacation mode disabled';
        } else {
          const duration = params?.duration || 30; // Default 30 days
          await bike.activateVacationMode(duration);
          result.message = `Vacation mode enabled for ${duration} days`;
        }
        await bike.save();
        break;

      case 'share_live_location':
        const shareCode = Math.random().toString(36).substring(2, 8).toUpperCase();
        result = {
          shareCode,
          shareUrl: `${process.env.FRONTEND_URL || 'https://app.re-companion.com'}/live/${shareCode}`,
          expiresIn: '8 hours',
          message: 'Live location sharing activated'
        };
        
        // Store share code in cache
        await cache.set(`live-share:${shareCode}`, {
          bikeId,
          userId,
          startTime: new Date(),
          expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000)
        }, 8 * 60 * 60);
        break;

      case 'toggle_geofence':
        if (params?.enabled !== undefined) {
          bike.securitySettings.geofence.enabled = params.enabled;
          if (params.center && params.radius) {
            bike.securitySettings.geofence.center = params.center;
            bike.securitySettings.geofence.radius = params.radius;
            bike.securitySettings.geofence.sensitivity = params.sensitivity || 'medium';
          }
          await bike.save();
          result.message = `Geofence ${params.enabled ? 'enabled' : 'disabled'}`;
        }
        break;

      case 'emergency_immobilize':
        bike.securitySettings.immobilizer = true;
        await bike.save();
        
        // Create security alert
        await Alert.create({
          userId,
          bikeId,
          type: 'immobilizer_triggered',
          severity: 'critical',
          title: 'Emergency Immobilizer Activated',
          message: 'Your bike has been immobilized via emergency action',
          data: {
            location: bike.currentStatus.location.coordinates
          },
          metadata: {
            source: 'user',
            category: 'security',
            requiresAction: true
          }
        });
        
        result.message = 'Emergency immobilizer activated';
        break;

      case 'find_my_bike':
        // Flash lights and sound horn (would integrate with vehicle system)
        result = {
          message: 'Find my bike signal sent',
          location: bike.currentStatus.location,
          lastSeen: bike.currentStatus.lastSeen
        };
        break;

      default:
        return res.status(400).json({
          success: false,
          message: 'Invalid action specified'
        });
    }

    // Log the action
    logger.audit.vehicleAction(action, userId, bikeId, params);

    // Clear cache
    await cache.del(`user:${userId}:bike-status`);
    await cache.del(`user:${userId}:alerts`);

    res.status(200).json({
      success: true,
      message: result.message,
      data: result
    });

  } catch (error) {
    logger.error('Quick action error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to execute quick action'
    });
  }
};

/**
 * @desc    Get alerts for user
 * @route   GET /api/home/alerts/:userId
 * @access  Private
 */
const getAlerts = async (req, res) => {
  try {
    const { userId } = req.params;
    const { severity, type, status, limit = 20, page = 1 } = req.query;
    
    // Verify user access
    if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Try cache first
    const cacheKey = `user:${userId}:alerts:${JSON.stringify(req.query)}`;
    let cachedAlerts = await cache.get(cacheKey);
    
    if (cachedAlerts) {
      return res.status(200).json({
        success: true,
        data: cachedAlerts,
        cached: true
      });
    }

    // Build query filters
    const query = { userId, resolved: false };
    
    if (severity) query.severity = severity;
    if (type) query.type = type;
    if (status) query.status = status;

    // Get alerts with pagination
    const skip = (page - 1) * limit;
    const alerts = await Alert.find(query)
      .populate('bikeId', 'model vin')
      .sort({ createdAt: -1, priority: -1 })
      .limit(parseInt(limit))
      .skip(skip);

    const totalAlerts = await Alert.countDocuments(query);

    // Get alert summary
    const alertSummary = await Alert.aggregate([
      { $match: { userId: userId, resolved: false } },
      {
        $group: {
          _id: '$severity',
          count: { $sum: 1 }
        }
      }
    ]);

    const response = {
      alerts: alerts.map(alert => ({
        id: alert._id,
        type: alert.type,
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        bike: alert.bikeId ? {
          id: alert.bikeId._id,
          model: alert.bikeId.model.name,
          vin: alert.bikeId.vin
        } : null,
        status: alert.status,
        createdAt: alert.createdAt,
        timeAgo: alert.timeAgo,
        data: alert.data,
        actions: alert.actions,
        requiresAction: alert.metadata.requiresAction
      })),
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalAlerts / limit),
        totalAlerts,
        hasNext: skip + alerts.length < totalAlerts,
        hasPrev: page > 1
      },
      summary: {
        critical: alertSummary.find(s => s._id === 'critical')?.count || 0,
        high: alertSummary.find(s => s._id === 'high')?.count || 0,
        medium: alertSummary.find(s => s._id === 'medium')?.count || 0,
        low: alertSummary.find(s => s._id === 'low')?.count || 0
      }
    };

    // Cache for 2 minutes
    await cache.set(cacheKey, response, 120);

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get alerts error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch alerts'
    });
  }
};

/**
 * @desc    Get OTA update status for bike
 * @route   GET /api/home/ota-status/:bikeId
 * @access  Private
 */
const getOTAStatus = async (req, res) => {
  try {
    const { bikeId } = req.params;

    const bike = await Bike.findById(bikeId);
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found'
      });
    }

    // Verify access
    if (bike.userId.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const otaStatus = {
      bikeId: bike._id,
      currentVersion: bike.otaStatus.currentVersion,
      availableVersion: bike.otaStatus.availableVersion,
      updateAvailable: bike.otaStatus.updateAvailable,
      lastUpdateCheck: bike.otaStatus.lastUpdateCheck,
      updateHistory: bike.otaStatus.updateHistory.slice(-5), // Last 5 updates
      canUpdate: bike.currentStatus.connectionStatus === 'connected' && 
                bike.currentStatus.ignition === false &&
                bike.currentStatus.batteryLevel > 20
    };

    res.status(200).json({
      success: true,
      data: otaStatus
    });

  } catch (error) {
    logger.error('Get OTA status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch OTA status'
    });
  }
};

/**
 * @desc    Acknowledge alert
 * @route   PUT /api/home/alerts/:alertId/acknowledge
 * @access  Private
 */
const acknowledgeAlert = async (req, res) => {
  try {
    const { alertId } = req.params;
    const userId = req.user._id;

    const alert = await Alert.findOne({ _id: alertId, userId });
    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Alert not found'
      });
    }

    await alert.acknowledge(userId);

    // Clear cache
    await cache.del(`user:${userId}:alerts:*`);

    res.status(200).json({
      success: true,
      message: 'Alert acknowledged',
      data: {
        alertId: alert._id,
        status: alert.status,
        acknowledgedAt: alert.acknowledgedAt
      }
    });

  } catch (error) {
    logger.error('Acknowledge alert error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to acknowledge alert'
    });
  }
};

/**
 * @desc    Dismiss alert
 * @route   PUT /api/home/alerts/:alertId/dismiss
 * @access  Private
 */
const dismissAlert = async (req, res) => {
  try {
    const { alertId } = req.params;
    const userId = req.user._id;

    const alert = await Alert.findOne({ _id: alertId, userId });
    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Alert not found'
      });
    }

    await alert.dismiss();

    // Clear cache
    await cache.del(`user:${userId}:alerts:*`);

    res.status(200).json({
      success: true,
      message: 'Alert dismissed',
      data: {
        alertId: alert._id,
        status: alert.status
      }
    });

  } catch (error) {
    logger.error('Dismiss alert error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to dismiss alert'
    });
  }
};

module.exports = {
  getBikeStatus,
  quickAction,
  getAlerts,
  getOTAStatus,
  acknowledgeAlert,
  dismissAlert
};