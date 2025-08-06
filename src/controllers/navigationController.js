const Trip = require('../models/Trip');
const Bike = require('../models/Bike');
const Alert = require('../models/Alert');
const { cache } = require('../config/redis');
const logger = require('../config/logger');

/**
 * @desc    Get user's trip history
 * @route   GET /api/navigation/trips/:userId
 * @access  Private
 */
const getTrips = async (req, res) => {
  try {
    const { userId } = req.params;
    const { limit = 10, page = 1, bikeId, status = 'completed' } = req.query;
    
    // Verify user access
    if (req.user._id.toString() !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Build query
    const query = { userId };
    if (bikeId) query.bikeId = bikeId;
    if (status) query.isCompleted = status === 'completed';

    const skip = (page - 1) * limit;

    // Get trips with bike information
    const trips = await Trip.find(query)
      .populate('bikeId', 'model vin')
      .sort({ startTime: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .lean();

    const totalTrips = await Trip.countDocuments(query);

    // Calculate trip statistics
    const tripStats = await Trip.aggregate([
      { $match: { userId: userId, isCompleted: true } },
      {
        $group: {
          _id: null,
          totalDistance: { $sum: '$distance' },
          totalDuration: { $sum: '$duration' },
          totalTrips: { $sum: 1 },
          avgDistance: { $avg: '$distance' },
          avgDuration: { $avg: '$duration' },
          avgSpeed: { $avg: '$avgSpeed' },
          totalHarshEvents: { $sum: { $size: '$harshEvents' } }
        }
      }
    ]);

    const response = {
      trips: trips.map(trip => ({
        id: trip._id,
        bikeId: trip.bikeId._id,
        bikeName: `${trip.bikeId.model.name} (${trip.bikeId.vin.slice(-4)})`,
        startTime: trip.startTime,
        endTime: trip.endTime,
        distance: trip.distance,
        duration: trip.duration,
        durationFormatted: trip.durationFormatted,
        avgSpeed: trip.avgSpeed,
        maxSpeed: trip.maxSpeed,
        startLocation: trip.startLocation,
        endLocation: trip.endLocation,
        harshEventsCount: trip.harshEvents?.length || 0,
        drivingScore: trip.drivingScore,
        fuelEfficiency: trip.fuelEfficiency,
        tags: trip.tags
      })),
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalTrips / limit),
        totalTrips,
        hasNext: skip + trips.length < totalTrips,
        hasPrev: page > 1
      },
      stats: tripStats.length > 0 ? tripStats[0] : {
        totalDistance: 0,
        totalDuration: 0,
        totalTrips: 0,
        avgDistance: 0,
        avgDuration: 0,
        avgSpeed: 0,
        totalHarshEvents: 0
      }
    };

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get trips error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch trips'
    });
  }
};

/**
 * @desc    Get detailed trip information
 * @route   GET /api/navigation/trip/:tripId
 * @access  Private
 */
const getTripDetail = async (req, res) => {
  try {
    const { tripId } = req.params;

    const trip = await Trip.findById(tripId)
      .populate('bikeId', 'model vin')
      .populate('userId', 'name');

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: 'Trip not found'
      });
    }

    // Verify access
    if (trip.userId._id.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const response = {
      id: trip._id,
      user: {
        id: trip.userId._id,
        name: trip.userId.name
      },
      bike: {
        id: trip.bikeId._id,
        model: trip.bikeId.model.name,
        vin: trip.bikeId.vin
      },
      startTime: trip.startTime,
      endTime: trip.endTime,
      distance: trip.distance,
      duration: trip.duration,
      durationFormatted: trip.durationFormatted,
      avgSpeed: trip.avgSpeed,
      maxSpeed: trip.maxSpeed,
      fuelConsumed: trip.fuelConsumed,
      fuelEfficiency: trip.fuelEfficiency,
      startLocation: trip.startLocation,
      endLocation: trip.endLocation,
      route: trip.route,
      harshEvents: trip.harshEvents.map(event => ({
        type: event.type,
        severity: event.severity,
        location: event.location,
        timestamp: event.timestamp,
        value: event.value
      })),
      drivingScore: trip.drivingScore,
      stats: trip.stats,
      geoFence: trip.geoFence,
      liveShare: trip.liveShare.active ? {
        active: trip.liveShare.active,
        shareCode: trip.liveShare.shareCode,
        sharedWith: trip.liveShare.sharedWith,
        expiresAt: trip.liveShare.expiresAt
      } : null,
      isCompleted: trip.isCompleted,
      tags: trip.tags,
      notes: trip.notes
    };

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get trip detail error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch trip details'
    });
  }
};

/**
 * @desc    Start live trip sharing
 * @route   POST /api/navigation/live-share/:tripId
 * @access  Private
 */
const startLiveShare = async (req, res) => {
  try {
    const { tripId } = req.params;
    const { contacts = [], duration = 8 } = req.body;

    const trip = await Trip.findById(tripId);
    if (!trip) {
      return res.status(404).json({
        success: false,
        message: 'Trip not found'
      });
    }

    // Verify ownership
    if (trip.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Start live sharing
    await trip.startLiveShare(contacts, duration);

    // Store in cache for quick access
    await cache.set(`live-trip:${trip.liveShare.shareCode}`, {
      tripId: trip._id,
      userId: trip.userId,
      bikeId: trip.bikeId,
      startTime: trip.startTime,
      shareCode: trip.liveShare.shareCode,
      expiresAt: trip.liveShare.expiresAt
    }, duration * 60 * 60);

    logger.audit.vehicleAction('start_live_share', req.user._id, trip.bikeId, {
      tripId,
      shareCode: trip.liveShare.shareCode,
      contacts: contacts.length
    });

    res.status(200).json({
      success: true,
      message: 'Live sharing started',
      data: {
        shareCode: trip.liveShare.shareCode,
        shareUrl: `${process.env.FRONTEND_URL || 'https://app.re-companion.com'}/live/${trip.liveShare.shareCode}`,
        expiresAt: trip.liveShare.expiresAt,
        sharedWith: trip.liveShare.sharedWith
      }
    });

  } catch (error) {
    logger.error('Start live share error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to start live sharing'
    });
  }
};

/**
 * @desc    Set up geofence for bike
 * @route   POST /api/navigation/geo-fence
 * @access  Private
 */
const setGeoFence = async (req, res) => {
  try {
    const { bikeId, center, radius, sensitivity = 'medium', enabled = true } = req.body;

    const bike = await Bike.findById(bikeId);
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found'
      });
    }

    // Verify ownership
    if (bike.userId.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Update geofence settings
    bike.securitySettings.geofence = {
      enabled,
      center,
      radius,
      sensitivity
    };

    await bike.save();

    // Clear cache
    await cache.del(`user:${req.user._id}:bike-status`);

    logger.audit.vehicleAction('set_geofence', req.user._id, bikeId, {
      center,
      radius,
      sensitivity,
      enabled
    });

    res.status(200).json({
      success: true,
      message: 'Geofence updated successfully',
      data: {
        bikeId,
        geofence: bike.securitySettings.geofence
      }
    });

  } catch (error) {
    logger.error('Set geofence error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to set geofence'
    });
  }
};

/**
 * @desc    Get bike's live location
 * @route   GET /api/navigation/bike-location/:bikeId
 * @access  Private
 */
const getBikeLocation = async (req, res) => {
  try {
    const { bikeId } = req.params;

    const bike = await Bike.findById(bikeId);
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found'
      });
    }

    // Verify ownership
    if (bike.userId.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Try to get live location from cache first
    let liveLocation = await cache.getLiveLocation(bikeId);
    
    if (!liveLocation) {
      // Fall back to database location
      liveLocation = {
        coordinates: bike.currentStatus.location.coordinates,
        address: bike.currentStatus.location.address,
        timestamp: bike.currentStatus.location.timestamp,
        isLive: false
      };
    } else {
      liveLocation.isLive = true;
    }

    const response = {
      bikeId,
      location: liveLocation,
      connectionStatus: bike.currentStatus.connectionStatus,
      lastSeen: bike.currentStatus.lastSeen,
      ignition: bike.currentStatus.ignition,
      speed: bike.currentStatus.speed,
      geofence: bike.securitySettings.geofence.enabled ? {
        center: bike.securitySettings.geofence.center,
        radius: bike.securitySettings.geofence.radius,
        isInside: bike.isInGeofence()
      } : null
    };

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get bike location error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bike location'
    });
  }
};

/**
 * @desc    Get live trip by share code (public endpoint)
 * @route   GET /api/navigation/live/:shareCode
 * @access  Public
 */
const getLiveTrip = async (req, res) => {
  try {
    const { shareCode } = req.params;

    // Try cache first
    let tripData = await cache.get(`live-trip:${shareCode}`);
    
    if (!tripData) {
      // Fall back to database
      const trip = await Trip.findByShareCode(shareCode);
      if (!trip) {
        return res.status(404).json({
          success: false,
          message: 'Live trip not found or expired'
        });
      }
      
      tripData = {
        tripId: trip._id,
        userId: trip.userId._id,
        bikeId: trip.bikeId._id,
        userName: trip.userId.name,
        bikeModel: trip.bikeId.model.name,
        startTime: trip.startTime,
        shareCode: trip.liveShare.shareCode,
        expiresAt: trip.liveShare.expiresAt
      };
    }

    // Get current bike location
    const bike = await Bike.findById(tripData.bikeId);
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found'
      });
    }

    const response = {
      shareCode,
      rider: {
        name: tripData.userName || 'RE Rider'
      },
      bike: {
        model: tripData.bikeModel || bike.model.name
      },
      trip: {
        startTime: tripData.startTime,
        status: 'active'
      },
      location: {
        coordinates: bike.currentStatus.location.coordinates,
        address: bike.currentStatus.location.address,
        timestamp: bike.currentStatus.location.timestamp
      },
      status: {
        speed: bike.currentStatus.speed,
        connectionStatus: bike.currentStatus.connectionStatus,
        lastSeen: bike.currentStatus.lastSeen
      },
      expiresAt: tripData.expiresAt
    };

    res.status(200).json({
      success: true,
      data: response
    });

  } catch (error) {
    logger.error('Get live trip error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch live trip data'
    });
  }
};

/**
 * @desc    Start a new trip
 * @route   POST /api/navigation/trip/start
 * @access  Private
 */
const startTrip = async (req, res) => {
  try {
    const { bikeId, startLocation, geoFence } = req.body;
    const userId = req.user._id;

    const bike = await Bike.findById(bikeId);
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found'
      });
    }

    // Verify ownership
    if (bike.userId.toString() !== userId.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Create new trip
    const trip = new Trip({
      bikeId,
      userId,
      startTime: new Date(),
      startLocation,
      geoFence: geoFence || { enabled: false }
    });

    await trip.save();

    // Update bike's trip reference
    bike.trips.push(trip._id);
    await bike.save();

    logger.audit.vehicleAction('start_trip', userId, bikeId, {
      tripId: trip._id,
      startLocation: startLocation.coordinates
    });

    res.status(201).json({
      success: true,
      message: 'Trip started successfully',
      data: {
        tripId: trip._id,
        startTime: trip.startTime,
        startLocation: trip.startLocation
      }
    });

  } catch (error) {
    logger.error('Start trip error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to start trip'
    });
  }
};

/**
 * @desc    End a trip
 * @route   POST /api/navigation/trip/:tripId/end
 * @access  Private
 */
const endTrip = async (req, res) => {
  try {
    const { tripId } = req.params;
    const { endLocation } = req.body;

    const trip = await Trip.findById(tripId);
    if (!trip) {
      return res.status(404).json({
        success: false,
        message: 'Trip not found'
      });
    }

    // Verify ownership
    if (trip.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Complete the trip
    await trip.completeTrip(endLocation);

    logger.audit.vehicleAction('end_trip', req.user._id, trip.bikeId, {
      tripId: trip._id,
      duration: trip.duration,
      distance: trip.distance
    });

    res.status(200).json({
      success: true,
      message: 'Trip completed successfully',
      data: {
        tripId: trip._id,
        duration: trip.duration,
        distance: trip.distance,
        avgSpeed: trip.avgSpeed,
        drivingScore: trip.drivingScore
      }
    });

  } catch (error) {
    logger.error('End trip error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to end trip'
    });
  }
};

module.exports = {
  getTrips,
  getTripDetail,
  startLiveShare,
  setGeoFence,
  getBikeLocation,
  getLiveTrip,
  startTrip,
  endTrip
};