const express = require('express');
const router = express.Router();
const { authenticate, verifyBikeOwnership, auditLog } = require('../middleware/auth');
const { validateRequest, validateObjectIds } = require('../middleware/validation');
const Trip = require('../models/Trip');
const Bike = require('../models/Bike');
const cacheService = require('../services/cacheService');
const logger = require('../utils/logger');
const { navigationValidation } = require('../validation/schemas');

/**
 * @swagger
 * /navigation/trips/{userId}:
 *   get:
 *     summary: Get user's trip history
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.get('/trips/:userId',
  authenticate,
  validateObjectIds(['userId']),
  async (req, res) => {
    try {
      const { userId } = req.params;
      const { page = 1, limit = 20, status, startDate, endDate, bikeId } = req.query;

      // Verify user can access this data
      if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied',
          code: 'ACCESS_DENIED'
        });
      }

      const skip = (page - 1) * limit;
      
      // Build query
      const query = {
        userId: userId,
        ...(status && { status }),
        ...(bikeId && { bikeId }),
        ...(startDate || endDate) && {
          startTime: {
            ...(startDate && { $gte: new Date(startDate) }),
            ...(endDate && { $lte: new Date(endDate) })
          }
        }
      };

      // Get trips with bike info
      const [trips, totalCount] = await Promise.all([
        Trip.find(query)
          .populate('bikeId', 'model vin')
          .sort({ startTime: -1 })
          .skip(skip)
          .limit(parseInt(limit))
          .lean(),
        Trip.countDocuments(query)
      ]);

      // Format trips
      const formattedTrips = trips.map(trip => ({
        ...trip,
        bike: trip.bikeId,
        bikeId: trip.bikeId._id,
        durationFormatted: trip.duration ? 
          `${Math.floor(trip.duration / 60)}h ${trip.duration % 60}m` : '0m',
        distanceFormatted: `${(trip.distance || 0).toFixed(1)} km`,
        avgSpeedFormatted: `${(trip.avgSpeed || 0).toFixed(1)} km/h`
      }));

      res.json({
        success: true,
        data: {
          trips: formattedTrips,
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
      logger.logError('Error fetching trips', error, { userId: req.params.userId });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch trips',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/trip/{tripId}:
 *   get:
 *     summary: Get detailed trip information
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.get('/trip/:tripId',
  authenticate,
  validateObjectIds(['tripId']),
  async (req, res) => {
    try {
      const { tripId } = req.params;

      const trip = await Trip.findOne({
        _id: tripId,
        userId: req.user._id
      }).populate('bikeId', 'model vin').lean();

      if (!trip) {
        return res.status(404).json({
          success: false,
          message: 'Trip not found',
          code: 'TRIP_NOT_FOUND'
        });
      }

      // Add formatted fields
      const formattedTrip = {
        ...trip,
        bike: trip.bikeId,
        bikeId: trip.bikeId._id,
        durationFormatted: trip.duration ? 
          `${Math.floor(trip.duration / 60)}h ${trip.duration % 60}m` : '0m',
        distanceFormatted: `${(trip.distance || 0).toFixed(1)} km`,
        avgSpeedFormatted: `${(trip.avgSpeed || 0).toFixed(1)} km/h`,
        maxSpeedFormatted: `${(trip.maxSpeed || 0).toFixed(1)} km/h`,
        harshEventsCount: trip.harshEvents?.length || 0,
        mapTracePoints: trip.mapTrace?.length || 0
      };

      res.json({
        success: true,
        data: formattedTrip
      });

    } catch (error) {
      logger.logError('Error fetching trip details', error, { 
        userId: req.user._id, 
        tripId: req.params.tripId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch trip details',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/trip/start:
 *   post:
 *     summary: Start a new trip
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.post('/trip/start',
  authenticate,
  validateRequest(navigationValidation.startTrip),
  auditLog('trip_start'),
  async (req, res) => {
    try {
      const { bikeId, startLocation, geoFence } = req.body;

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

      // Check if there's already an ongoing trip
      const ongoingTrip = await Trip.findOne({
        bikeId,
        userId: req.user._id,
        status: 'ongoing'
      });

      if (ongoingTrip) {
        return res.status(400).json({
          success: false,
          message: 'There is already an ongoing trip for this bike',
          code: 'TRIP_ALREADY_ACTIVE'
        });
      }

      // Create new trip
      const trip = new Trip({
        bikeId,
        userId: req.user._id,
        startTime: new Date(),
        startLocation,
        status: 'ongoing',
        geoFence: geoFence || { enabled: false }
      });

      await trip.save();

      // Update bike's current trip
      bike.tripIds.push(trip._id);
      await bike.save();

      logger.logBikeAction('trip_started', req.user._id, bikeId, { tripId: trip._id });

      res.status(201).json({
        success: true,
        data: {
          tripId: trip._id,
          startTime: trip.startTime,
          status: trip.status,
          message: 'Trip started successfully'
        }
      });

    } catch (error) {
      logger.logError('Error starting trip', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to start trip',
        code: 'TRIP_START_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/trip/{tripId}/end:
 *   post:
 *     summary: End an ongoing trip
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.post('/trip/:tripId/end',
  authenticate,
  validateObjectIds(['tripId']),
  validateRequest(navigationValidation.endTrip),
  auditLog('trip_end'),
  async (req, res) => {
    try {
      const { tripId } = req.params;
      const { endLocation, notes, tags } = req.body;

      const trip = await Trip.findOne({
        _id: tripId,
        userId: req.user._id,
        status: 'ongoing'
      });

      if (!trip) {
        return res.status(404).json({
          success: false,
          message: 'Ongoing trip not found',
          code: 'TRIP_NOT_FOUND'
        });
      }

      // End the trip
      await trip.endTrip(endLocation);

      // Add optional data
      if (notes) trip.notes = notes;
      if (tags) trip.tags = tags;

      await trip.save();

      logger.logBikeAction('trip_ended', req.user._id, trip.bikeId, { tripId });

      res.json({
        success: true,
        data: {
          tripId,
          endTime: trip.endTime,
          duration: trip.duration,
          distance: trip.distance,
          avgSpeed: trip.avgSpeed,
          ecoScore: trip.analytics.ecoScore,
          safetyScore: trip.analytics.safetyScore,
          message: 'Trip ended successfully'
        }
      });

    } catch (error) {
      logger.logError('Error ending trip', error, { 
        userId: req.user._id, 
        tripId: req.params.tripId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to end trip',
        code: 'TRIP_END_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/trip/{tripId}/trace:
 *   post:
 *     summary: Add location point to trip trace
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.post('/trip/:tripId/trace',
  authenticate,
  validateObjectIds(['tripId']),
  validateRequest(navigationValidation.addTripPoint),
  async (req, res) => {
    try {
      const { tripId } = req.params;
      const pointData = req.body;

      const trip = await Trip.findOne({
        _id: tripId,
        userId: req.user._id,
        status: 'ongoing'
      });

      if (!trip) {
        return res.status(404).json({
          success: false,
          message: 'Ongoing trip not found',
          code: 'TRIP_NOT_FOUND'
        });
      }

      await trip.addTracePoint(pointData);

      res.json({
        success: true,
        message: 'Location point added to trip'
      });

    } catch (error) {
      logger.logError('Error adding trip point', error, { 
        userId: req.user._id, 
        tripId: req.params.tripId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to add location point',
        code: 'TRACE_POINT_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/live-share/{tripId}:
 *   post:
 *     summary: Start live trip sharing
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.post('/live-share/:tripId',
  authenticate,
  validateObjectIds(['tripId']),
  validateRequest(navigationValidation.shareTrip),
  auditLog('trip_share'),
  async (req, res) => {
    try {
      const { tripId } = req.params;
      const { duration, contacts } = req.body;

      const trip = await Trip.findOne({
        _id: tripId,
        userId: req.user._id,
        status: 'ongoing'
      });

      if (!trip) {
        return res.status(404).json({
          success: false,
          message: 'Ongoing trip not found',
          code: 'TRIP_NOT_FOUND'
        });
      }

      // Generate live share token
      await trip.generateLiveShareToken(duration);

      // Add contacts if provided
      if (contacts) {
        trip.sharedWith = contacts.map(contact => ({
          ...contact,
          sharedAt: new Date()
        }));
        await trip.save();
      }

      logger.logBikeAction('trip_share_started', req.user._id, trip.bikeId, { 
        tripId,
        duration,
        contactsCount: contacts?.length || 0 
      });

      res.json({
        success: true,
        data: {
          shareToken: trip.liveShareToken,
          shareUrl: `${process.env.FRONTEND_URL}/share/trip/${trip.liveShareToken}`,
          expiresAt: trip.liveShareExpiry,
          message: 'Live sharing started'
        }
      });

    } catch (error) {
      logger.logError('Error starting live share', error, { 
        userId: req.user._id, 
        tripId: req.params.tripId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to start live sharing',
        code: 'LIVE_SHARE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/geo-fence:
 *   post:
 *     summary: Set geofence for bike
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.post('/geo-fence',
  authenticate,
  validateRequest(navigationValidation.setGeofence),
  auditLog('geofence_set'),
  async (req, res) => {
    try {
      const { bikeId, enabled, radius, centerLat, centerLng, sensitivity } = req.body;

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

      // Update geofence settings
      bike.geofence = {
        enabled,
        radius,
        centerLat,
        centerLng,
        sensitivity
      };

      await bike.save();

      logger.logBikeAction('geofence_updated', req.user._id, bikeId, {
        enabled,
        radius,
        sensitivity
      });

      res.json({
        success: true,
        data: {
          geofence: bike.geofence,
          message: 'Geofence settings updated'
        }
      });

    } catch (error) {
      logger.logError('Error setting geofence', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to set geofence',
        code: 'GEOFENCE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/bike-location/{bikeId}:
 *   get:
 *     summary: Get current bike location
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.get('/bike-location/:bikeId',
  authenticate,
  verifyBikeOwnership(),
  async (req, res) => {
    try {
      const { bikeId } = req.params;

      // Check cache first
      const cacheKey = `bike_location:${bikeId}`;
      const cachedLocation = await cacheService.get(cacheKey);

      if (cachedLocation) {
        return res.json({
          success: true,
          data: cachedLocation,
          cached: true
        });
      }

      const bike = await Bike.findById(bikeId).select('currentStatus.location model vin');

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Bike not found',
          code: 'BIKE_NOT_FOUND'
        });
      }

      const locationData = {
        bikeId,
        model: bike.model,
        vin: bike.vin,
        location: bike.currentStatus.location,
        lastUpdated: bike.currentStatus.location.lastUpdated
      };

      // Cache for 30 seconds
      await cacheService.set(cacheKey, locationData, 30);

      res.json({
        success: true,
        data: locationData
      });

    } catch (error) {
      logger.logError('Error fetching bike location', error, { 
        userId: req.user._id, 
        bikeId: req.params.bikeId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch bike location',
        code: 'LOCATION_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /navigation/trip-analytics/{userId}:
 *   get:
 *     summary: Get trip analytics and statistics
 *     tags: [Navigation]
 *     security:
 *       - bearerAuth: []
 */
router.get('/trip-analytics/:userId',
  authenticate,
  validateObjectIds(['userId']),
  async (req, res) => {
    try {
      const { userId } = req.params;
      const { period = '30d', bikeId } = req.query;

      // Verify user can access this data
      if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied',
          code: 'ACCESS_DENIED'
        });
      }

      // Calculate date range
      const now = new Date();
      let startDate;
      
      switch (period) {
        case '7d':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case '30d':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case '90d':
          startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
          break;
        case '1y':
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          break;
        default:
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      }

      const matchQuery = {
        userId: require('mongoose').Types.ObjectId(userId),
        status: 'completed',
        startTime: { $gte: startDate },
        ...(bikeId && { bikeId: require('mongoose').Types.ObjectId(bikeId) })
      };

      const analytics = await Trip.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: null,
            totalTrips: { $sum: 1 },
            totalDistance: { $sum: '$distance' },
            totalDuration: { $sum: '$duration' },
            avgSpeed: { $avg: '$avgSpeed' },
            maxSpeed: { $max: '$maxSpeed' },
            avgEcoScore: { $avg: '$analytics.ecoScore' },
            avgSafetyScore: { $avg: '$analytics.safetyScore' },
            totalHarshEvents: { $sum: { $size: '$harshEvents' } },
            totalFuelConsumed: { $sum: '$fuelConsumed' }
          }
        }
      ]);

      const stats = analytics[0] || {
        totalTrips: 0,
        totalDistance: 0,
        totalDuration: 0,
        avgSpeed: 0,
        maxSpeed: 0,
        avgEcoScore: 0,
        avgSafetyScore: 0,
        totalHarshEvents: 0,
        totalFuelConsumed: 0
      };

      // Format the response
      const formattedStats = {
        period,
        totalTrips: stats.totalTrips,
        totalDistance: Math.round(stats.totalDistance * 10) / 10,
        totalDuration: Math.round(stats.totalDuration),
        avgSpeed: Math.round(stats.avgSpeed * 10) / 10,
        maxSpeed: Math.round(stats.maxSpeed * 10) / 10,
        avgEcoScore: Math.round(stats.avgEcoScore),
        avgSafetyScore: Math.round(stats.avgSafetyScore),
        totalHarshEvents: stats.totalHarshEvents,
        totalFuelConsumed: Math.round(stats.totalFuelConsumed * 100) / 100,
        avgFuelEfficiency: stats.totalFuelConsumed > 0 ? 
          Math.round((stats.totalDistance / stats.totalFuelConsumed) * 10) / 10 : 0
      };

      res.json({
        success: true,
        data: formattedStats
      });

    } catch (error) {
      logger.logError('Error fetching trip analytics', error, { userId: req.params.userId });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch trip analytics',
        code: 'ANALYTICS_ERROR'
      });
    }
  }
);

module.exports = router;