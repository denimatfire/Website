const express = require('express');
const router = express.Router();
const { authenticate, verifyBikeOwnership, auditLog, authorize } = require('../middleware/auth');
const { validateRequest, validateObjectIds } = require('../middleware/validation');
const User = require('../models/User');
const Bike = require('../models/Bike');
const Service = require('../models/Service');
const cacheService = require('../services/cacheService');
const logger = require('../utils/logger');
const { myreValidation } = require('../validation/schemas');

/**
 * @swagger
 * /myre/profile/{userId}:
 *   get:
 *     summary: Get user profile and bike ownership info
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.get('/profile/:userId',
  authenticate,
  validateObjectIds(['userId']),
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

      const user = await User.findById(userId)
        .populate({
          path: 'bikes',
          select: 'model vin currentStatus.location lastServiceDate nextServiceDue',
          match: { isActive: true }
        })
        .lean();

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found',
          code: 'USER_NOT_FOUND'
        });
      }

      // Format response
      const profileData = {
        user: {
          _id: user._id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          role: user.role,
          preferences: user.preferences,
          emergencyContacts: user.emergencyContacts,
          lastLogin: user.lastLogin,
          createdAt: user.createdAt
        },
        bikes: user.bikes.map(bike => ({
          _id: bike._id,
          model: bike.model,
          vin: bike.vin,
          lastLocation: bike.currentStatus?.location,
          lastServiceDate: bike.lastServiceDate,
          nextServiceDue: bike.nextServiceDue
        })),
        stats: {
          totalBikes: user.bikes.length,
          memberSince: user.createdAt
        }
      };

      res.json({
        success: true,
        data: profileData
      });

    } catch (error) {
      logger.logError('Error fetching profile', error, { userId: req.params.userId });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch profile',
        code: 'FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/profile/update-pin:
 *   put:
 *     summary: Update user's digital PIN
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.put('/profile/update-pin',
  authenticate,
  validateRequest(myreValidation.updatePin),
  auditLog('pin_update'),
  async (req, res) => {
    try {
      const { currentPin, newPin } = req.body;
      const user = await User.findById(req.user._id);

      // Verify current PIN
      const isCurrentPinValid = await user.comparePin(currentPin);
      if (!isCurrentPinValid) {
        logger.logSecurityEvent('invalid_pin_attempt', req.user._id, {
          ip: req.ip,
          userAgent: req.headers['user-agent']
        });

        return res.status(400).json({
          success: false,
          message: 'Current PIN is incorrect',
          code: 'INVALID_CURRENT_PIN'
        });
      }

      // Update PIN
      user.pinHash = newPin; // Will be hashed by pre-save hook
      await user.save();

      logger.logSecurityEvent('pin_updated', req.user._id);

      res.json({
        success: true,
        message: 'PIN updated successfully'
      });

    } catch (error) {
      logger.logError('Error updating PIN', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to update PIN',
        code: 'PIN_UPDATE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/profile/update:
 *   put:
 *     summary: Update user profile information
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.put('/profile/update',
  authenticate,
  validateRequest(myreValidation.updateProfile),
  auditLog('profile_update'),
  async (req, res) => {
    try {
      const updateData = req.body;
      const user = await User.findById(req.user._id);

      // Update allowed fields
      const allowedFields = ['name', 'email', 'phone', 'preferences', 'emergencyContacts'];
      allowedFields.forEach(field => {
        if (updateData[field] !== undefined) {
          user[field] = updateData[field];
        }
      });

      await user.save();

      res.json({
        success: true,
        message: 'Profile updated successfully',
        data: {
          name: user.name,
          email: user.email,
          phone: user.phone,
          preferences: user.preferences,
          emergencyContacts: user.emergencyContacts
        }
      });

    } catch (error) {
      logger.logError('Error updating profile', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to update profile',
        code: 'PROFILE_UPDATE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/health/{bikeId}:
 *   get:
 *     summary: Get bike health status (TPMS, battery, fuel)
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.get('/health/:bikeId',
  authenticate,
  verifyBikeOwnership(),
  async (req, res) => {
    try {
      const { bikeId } = req.params;

      const bike = await Bike.findById(bikeId).select('currentStatus model vin');

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Bike not found',
          code: 'BIKE_NOT_FOUND'
        });
      }

      const healthData = {
        bikeId,
        model: bike.model,
        vin: bike.vin,
        health: {
          fuel: {
            level: bike.currentStatus.fuelLevel,
            status: bike.currentStatus.fuelLevel < 20 ? 'low' : 
                   bike.currentStatus.fuelLevel < 50 ? 'medium' : 'good'
          },
          battery: {
            level: bike.currentStatus.batteryLevel,
            status: bike.currentStatus.batteryLevel < 20 ? 'low' : 
                   bike.currentStatus.batteryLevel < 50 ? 'medium' : 'good'
          },
          tpms: {
            front: {
              pressure: bike.currentStatus.tpms.frontPressure,
              temperature: bike.currentStatus.tpms.frontTemp,
              status: bike.currentStatus.tpms.frontPressure < 25 ? 'low' : 
                     bike.currentStatus.tpms.frontPressure > 35 ? 'high' : 'normal'
            },
            rear: {
              pressure: bike.currentStatus.tpms.rearPressure,
              temperature: bike.currentStatus.tpms.rearTemp,
              status: bike.currentStatus.tpms.rearPressure < 25 ? 'low' : 
                     bike.currentStatus.tpms.rearPressure > 35 ? 'high' : 'normal'
            }
          },
          engine: {
            temperature: bike.currentStatus.engineTemp,
            status: bike.currentStatus.engineTemp > 100 ? 'hot' : 
                   bike.currentStatus.engineTemp < 0 ? 'cold' : 'normal'
          },
          overall: 'good' // This would be calculated based on all parameters
        },
        lastUpdated: new Date()
      };

      // Calculate overall health status
      const issues = [];
      if (healthData.health.fuel.status === 'low') issues.push('Low fuel');
      if (healthData.health.battery.status === 'low') issues.push('Low battery');
      if (healthData.health.tpms.front.status !== 'normal') issues.push('Front tire pressure');
      if (healthData.health.tpms.rear.status !== 'normal') issues.push('Rear tire pressure');
      if (healthData.health.engine.status !== 'normal') issues.push('Engine temperature');

      if (issues.length > 2) {
        healthData.health.overall = 'poor';
      } else if (issues.length > 0) {
        healthData.health.overall = 'fair';
      }

      healthData.health.issues = issues;

      res.json({
        success: true,
        data: healthData
      });

    } catch (error) {
      logger.logError('Error fetching bike health', error, { 
        userId: req.user._id, 
        bikeId: req.params.bikeId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch bike health',
        code: 'HEALTH_FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/diagnostics/{bikeId}:
 *   get:
 *     summary: Get bike diagnostics and DTC codes
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.get('/diagnostics/:bikeId',
  authenticate,
  verifyBikeOwnership(),
  async (req, res) => {
    try {
      const { bikeId } = req.params;

      const bike = await Bike.findById(bikeId).select('currentStatus.diagnostics model vin');

      if (!bike) {
        return res.status(404).json({
          success: false,
          message: 'Bike not found',
          code: 'BIKE_NOT_FOUND'
        });
      }

      const diagnosticsData = {
        bikeId,
        model: bike.model,
        vin: bike.vin,
        diagnostics: {
          dtcCodes: bike.currentStatus.diagnostics.dtcCodes || [],
          engineHours: bike.currentStatus.diagnostics.engineHours || 0,
          lastDiagnosticRun: bike.currentStatus.diagnostics.lastDiagnosticRun,
          status: bike.currentStatus.diagnostics.dtcCodes?.length > 0 ? 'issues_found' : 'all_clear'
        },
        recommendations: []
      };

      // Add recommendations based on DTC codes
      if (diagnosticsData.diagnostics.dtcCodes.length > 0) {
        diagnosticsData.recommendations.push('Schedule a service appointment to address diagnostic codes');
      }

      if (diagnosticsData.diagnostics.engineHours > 100) {
        diagnosticsData.recommendations.push('Consider routine maintenance check');
      }

      res.json({
        success: true,
        data: diagnosticsData
      });

    } catch (error) {
      logger.logError('Error fetching diagnostics', error, { 
        userId: req.user._id, 
        bikeId: req.params.bikeId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch diagnostics',
        code: 'DIAGNOSTICS_FETCH_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/service/book:
 *   post:
 *     summary: Book a service appointment
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.post('/service/book',
  authenticate,
  validateRequest(myreValidation.bookService),
  auditLog('service_booking'),
  async (req, res) => {
    try {
      const { bikeId, serviceCenterId, serviceType, scheduledDate, scheduledTime, customerNotes, priority } = req.body;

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

      // Create service booking
      const service = new Service({
        bikeId,
        userId: req.user._id,
        serviceCenter: {
          id: serviceCenterId,
          // These would typically be fetched from a service center database
          name: 'Royal Enfield Service Center',
          address: '123 Main Street, City',
          phone: '+1234567890',
          email: 'service@royalenfield.com'
        },
        serviceType,
        scheduledDate: new Date(scheduledDate),
        scheduledTime,
        customerNotes,
        priority: priority || 'normal',
        status: 'scheduled'
      });

      await service.save();

      logger.logBikeAction('service_booked', req.user._id, bikeId, { 
        serviceId: service._id,
        serviceType,
        scheduledDate 
      });

      res.status(201).json({
        success: true,
        data: {
          bookingId: service.bookingId,
          serviceId: service._id,
          scheduledDate: service.scheduledDate,
          scheduledTime: service.scheduledTime,
          status: service.status,
          message: 'Service appointment booked successfully'
        }
      });

    } catch (error) {
      logger.logError('Error booking service', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to book service',
        code: 'SERVICE_BOOKING_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/service/history/{bikeId}:
 *   get:
 *     summary: Get service history for bike
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.get('/service/history/:bikeId',
  authenticate,
  verifyBikeOwnership(),
  async (req, res) => {
    try {
      const { bikeId } = req.params;
      const { page = 1, limit = 10, status } = req.query;

      const skip = (page - 1) * limit;
      const query = {
        bikeId,
        userId: req.user._id,
        ...(status && { status })
      };

      const [services, totalCount] = await Promise.all([
        Service.find(query)
          .sort({ scheduledDate: -1 })
          .skip(skip)
          .limit(parseInt(limit))
          .lean(),
        Service.countDocuments(query)
      ]);

      res.json({
        success: true,
        data: {
          services,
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
      logger.logError('Error fetching service history', error, { 
        userId: req.user._id, 
        bikeId: req.params.bikeId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to fetch service history',
        code: 'SERVICE_HISTORY_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/service/{serviceId}/feedback:
 *   post:
 *     summary: Submit service feedback
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.post('/service/:serviceId/feedback',
  authenticate,
  validateObjectIds(['serviceId']),
  validateRequest(myreValidation.submitFeedback),
  async (req, res) => {
    try {
      const { serviceId } = req.params;
      const feedbackData = req.body;

      const service = await Service.findOne({
        _id: serviceId,
        userId: req.user._id,
        status: 'completed'
      });

      if (!service) {
        return res.status(404).json({
          success: false,
          message: 'Completed service not found',
          code: 'SERVICE_NOT_FOUND'
        });
      }

      await service.submitFeedback(feedbackData.rating, feedbackData.comments, feedbackData.wouldRecommend);

      res.json({
        success: true,
        message: 'Feedback submitted successfully'
      });

    } catch (error) {
      logger.logError('Error submitting feedback', error, { 
        userId: req.user._id, 
        serviceId: req.params.serviceId 
      });
      res.status(500).json({
        success: false,
        message: 'Failed to submit feedback',
        code: 'FEEDBACK_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/security/mode:
 *   post:
 *     summary: Update bike security mode
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.post('/security/mode',
  authenticate,
  validateRequest(myreValidation.updateSecurityMode),
  auditLog('security_mode_update'),
  async (req, res) => {
    try {
      const { bikeId, mode, enabled } = req.body;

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

      // Update security mode
      switch (mode) {
        case 'vacation':
          bike.currentStatus.security.vacationMode = enabled;
          break;
        case 'extended':
          bike.currentStatus.security.extendedMode = enabled;
          break;
        case 'normal':
          bike.currentStatus.security.vacationMode = false;
          bike.currentStatus.security.extendedMode = false;
          break;
        default:
          return res.status(400).json({
            success: false,
            message: 'Invalid security mode',
            code: 'INVALID_MODE'
          });
      }

      await bike.save();

      logger.logSecurityEvent('security_mode_changed', req.user._id, {
        bikeId,
        mode,
        enabled
      });

      res.json({
        success: true,
        data: {
          mode,
          enabled,
          security: bike.currentStatus.security,
          message: 'Security mode updated'
        }
      });

    } catch (error) {
      logger.logError('Error updating security mode', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to update security mode',
        code: 'SECURITY_MODE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/privacy/settings:
 *   put:
 *     summary: Update privacy settings
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.put('/privacy/settings',
  authenticate,
  validateRequest(myreValidation.updatePrivacySettings),
  auditLog('privacy_update'),
  async (req, res) => {
    try {
      const privacySettings = req.body;
      const user = await User.findById(req.user._id);

      // Update privacy preferences
      if (privacySettings.shareLocation !== undefined) {
        user.preferences.privacy.shareLocation = privacySettings.shareLocation;
      }
      if (privacySettings.shareTrips !== undefined) {
        user.preferences.privacy.shareTrips = privacySettings.shareTrips;
      }
      if (privacySettings.analytics !== undefined) {
        user.preferences.privacy.analytics = privacySettings.analytics;
      }
      if (privacySettings.notifications) {
        Object.assign(user.preferences.notifications, privacySettings.notifications);
      }

      await user.save();

      res.json({
        success: true,
        data: {
          privacy: user.preferences.privacy,
          notifications: user.preferences.notifications,
          message: 'Privacy settings updated'
        }
      });

    } catch (error) {
      logger.logError('Error updating privacy settings', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to update privacy settings',
        code: 'PRIVACY_UPDATE_ERROR'
      });
    }
  }
);

/**
 * @swagger
 * /myre/support/faq:
 *   get:
 *     summary: Get frequently asked questions
 *     tags: [MyRE]
 */
router.get('/support/faq', async (req, res) => {
  try {
    // This would typically be fetched from a database or CMS
    const faqData = [
      {
        id: 1,
        category: 'Account',
        question: 'How do I reset my PIN?',
        answer: 'You can reset your PIN from the Profile section in the MyRE tab. You will need to enter your current PIN to set a new one.'
      },
      {
        id: 2,
        category: 'Bike',
        question: 'How do I add a new bike to my account?',
        answer: 'Contact your Royal Enfield dealer to register your new bike. They will link it to your account using your VIN number.'
      },
      {
        id: 3,
        category: 'Service',
        question: 'How do I book a service appointment?',
        answer: 'Go to the Service section in MyRE tab and select "Book Service". Choose your preferred date, time, and service center.'
      },
      {
        id: 4,
        category: 'Security',
        question: 'What is vacation mode?',
        answer: 'Vacation mode extends the time before your bike goes into deep sleep, useful when parked for extended periods.'
      },
      {
        id: 5,
        category: 'Trip',
        question: 'How accurate is the trip tracking?',
        answer: 'Trip tracking uses GPS and is accurate to within a few meters. Accuracy may vary in areas with poor GPS signal.'
      }
    ];

    const { category } = req.query;
    let filteredFaqs = faqData;

    if (category) {
      filteredFaqs = faqData.filter(faq => 
        faq.category.toLowerCase() === category.toLowerCase()
      );
    }

    res.json({
      success: true,
      data: {
        faqs: filteredFaqs,
        categories: ['Account', 'Bike', 'Service', 'Security', 'Trip']
      }
    });

  } catch (error) {
    logger.logError('Error fetching FAQ', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch FAQ',
      code: 'FAQ_FETCH_ERROR'
    });
  }
});

/**
 * @swagger
 * /myre/support/chat:
 *   post:
 *     summary: Submit a support message
 *     tags: [MyRE]
 *     security:
 *       - bearerAuth: []
 */
router.post('/support/chat',
  authenticate,
  async (req, res) => {
    try {
      const { message, category = 'general', priority = 'normal' } = req.body;

      if (!message || message.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Message is required',
          code: 'MESSAGE_REQUIRED'
        });
      }

      // This would typically create a support ticket in a ticketing system
      const supportTicket = {
        ticketId: `RE${Date.now()}`,
        userId: req.user._id,
        message: message.trim(),
        category,
        priority,
        status: 'open',
        createdAt: new Date()
      };

      logger.info('Support ticket created', {
        ticketId: supportTicket.ticketId,
        userId: req.user._id,
        category,
        priority
      });

      res.json({
        success: true,
        data: {
          ticketId: supportTicket.ticketId,
          status: supportTicket.status,
          message: 'Support ticket created successfully. We will get back to you soon.'
        }
      });

    } catch (error) {
      logger.logError('Error creating support ticket', error, { userId: req.user._id });
      res.status(500).json({
        success: false,
        message: 'Failed to submit support request',
        code: 'SUPPORT_ERROR'
      });
    }
  }
);

module.exports = router;