const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../config/logger');

const socketHandler = (io) => {
  // Authentication middleware for socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      
      if (!token) {
        return next(new Error('Authentication error'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.userId).select('-pinHash');
      
      if (!user || !user.isActive) {
        return next(new Error('Authentication error'));
      }

      socket.userId = user._id.toString();
      socket.user = user;
      next();
    } catch (error) {
      logger.error('Socket authentication error:', error);
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket) => {
    logger.info(`User connected via socket: ${socket.userId}`);

    // Join user-specific room for notifications
    socket.join(`user:${socket.userId}`);

    // Join bike-specific rooms for owned bikes
    socket.user.bikes.forEach(bikeId => {
      socket.join(`bike:${bikeId}`);
    });

    // Handle vehicle status subscription
    socket.on('subscribe:vehicle', (bikeId) => {
      // Verify user owns this bike
      if (socket.user.bikes.includes(bikeId)) {
        socket.join(`vehicle:${bikeId}`);
        logger.info(`User ${socket.userId} subscribed to vehicle ${bikeId}`);
      } else {
        socket.emit('error', { message: 'Unauthorized bike access' });
      }
    });

    // Handle trip subscription
    socket.on('subscribe:trip', (tripId) => {
      socket.join(`trip:${tripId}`);
      logger.info(`User ${socket.userId} subscribed to trip ${tripId}`);
    });

    // Handle live location sharing
    socket.on('share:location', (data) => {
      const { shareCode, location } = data;
      // Broadcast to anyone tracking this share code
      socket.to(`live:${shareCode}`).emit('location:update', {
        location,
        timestamp: new Date(),
        shareCode
      });
    });

    // Handle alert acknowledgment
    socket.on('alert:acknowledge', (alertId) => {
      logger.info(`User ${socket.userId} acknowledged alert ${alertId}`);
      // Could trigger database update here
    });

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      logger.info(`User ${socket.userId} disconnected: ${reason}`);
    });

    // Handle errors
    socket.on('error', (error) => {
      logger.error(`Socket error for user ${socket.userId}:`, error);
    });
  });

  // Helper functions for emitting events
  const socketEmitters = {
    // Emit vehicle status update to all subscribers
    emitVehicleStatus: (bikeId, status) => {
      io.to(`vehicle:${bikeId}`).emit('vehicle:status', {
        bikeId,
        status,
        timestamp: new Date()
      });
    },

    // Emit new alert to user
    emitAlert: (userId, alert) => {
      io.to(`user:${userId}`).emit('alert:new', alert);
    },

    // Emit trip update
    emitTripUpdate: (tripId, data) => {
      io.to(`trip:${tripId}`).emit('trip:update', {
        tripId,
        ...data,
        timestamp: new Date()
      });
    },

    // Emit live location update
    emitLiveLocation: (shareCode, location) => {
      io.to(`live:${shareCode}`).emit('location:update', {
        location,
        timestamp: new Date(),
        shareCode
      });
    },

    // Emit OTA update notification
    emitOTAUpdate: (bikeId, updateInfo) => {
      io.to(`bike:${bikeId}`).emit('ota:update', updateInfo);
    },

    // Emit service reminder
    emitServiceReminder: (userId, reminder) => {
      io.to(`user:${userId}`).emit('service:reminder', reminder);
    }
  };

  // Attach emitters to io instance for use by other modules
  io.emitters = socketEmitters;

  return io;
};

module.exports = socketHandler;