const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const helmet = require('helmet');
const { body, param, query, validationResult } = require('express-validator');
const logger = require('../config/logger');

// Global rate limiter
const globalLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP to 100 requests per windowMs
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again later.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.audit.securityEvent('rate_limit_exceeded', null, {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      endpoint: req.originalUrl
    });
    
    res.status(429).json({
      success: false,
      message: 'Too many requests from this IP, please try again later.',
      retryAfter: Math.ceil(15 * 60) // 15 minutes in seconds
    });
  }
});

// Strict rate limiter for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per windowMs
  skipSuccessfulRequests: true,
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again later.',
  },
  handler: (req, res) => {
    logger.audit.securityEvent('auth_rate_limit_exceeded', null, {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      endpoint: req.originalUrl
    });
    
    res.status(429).json({
      success: false,
      message: 'Too many authentication attempts, please try again later.',
      retryAfter: Math.ceil(15 * 60)
    });
  }
});

// Vehicle action rate limiter (for security-sensitive operations)
const vehicleActionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 10, // limit each IP to 10 vehicle actions per 5 minutes
  message: {
    success: false,
    message: 'Too many vehicle actions, please try again later.',
  },
  handler: (req, res) => {
    logger.audit.securityEvent('vehicle_action_rate_limit', req.user?._id, {
      ip: req.ip,
      endpoint: req.originalUrl
    });
    
    res.status(429).json({
      success: false,
      message: 'Too many vehicle actions, please try again later.',
      retryAfter: Math.ceil(5 * 60)
    });
  }
});

// Input validation middleware
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    logger.warn('Validation errors:', {
      errors: errors.array(),
      body: req.body,
      params: req.params,
      query: req.query,
      userId: req.user?._id
    });
    
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }
  next();
};

// Common validation rules
const validationRules = {
  // User validation
  userRegistration: [
    body('name')
      .trim()
      .isLength({ min: 2, max: 100 })
      .withMessage('Name must be between 2 and 100 characters'),
    body('email')
      .isEmail()
      .normalizeEmail()
      .withMessage('Please provide a valid email'),
    body('phone')
      .isMobilePhone('any')
      .withMessage('Please provide a valid phone number'),
    body('pin')
      .isLength({ min: 4, max: 6 })
      .isNumeric()
      .withMessage('PIN must be 4-6 digits')
  ],
  
  userLogin: [
    body('email')
      .isEmail()
      .normalizeEmail()
      .withMessage('Please provide a valid email'),
    body('pin')
      .isLength({ min: 4, max: 6 })
      .isNumeric()
      .withMessage('PIN must be 4-6 digits')
  ],
  
  // Bike validation
  bikeRegistration: [
    body('vin')
      .isLength({ min: 17, max: 17 })
      .matches(/^[A-HJ-NPR-Z0-9]{17}$/)
      .withMessage('VIN must be exactly 17 characters'),
    body('model.name')
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Model name is required'),
    body('model.year')
      .isInt({ min: 2000, max: new Date().getFullYear() + 1 })
      .withMessage('Invalid manufacturing year')
  ],
  
  // Location validation
  location: [
    body('longitude')
      .isFloat({ min: -180, max: 180 })
      .withMessage('Invalid longitude'),
    body('latitude')
      .isFloat({ min: -90, max: 90 })
      .withMessage('Invalid latitude')
  ],
  
  // Trip validation
  tripStart: [
    body('startLocation.coordinates')
      .isArray({ min: 2, max: 2 })
      .withMessage('Start location coordinates required'),
    body('startLocation.coordinates.*')
      .isFloat()
      .withMessage('Invalid coordinates')
  ],
  
  // Service booking validation
  serviceBooking: [
    body('serviceType')
      .isIn([
        'general_service', 'oil_change', 'brake_service', 'tire_replacement',
        'battery_replacement', 'chain_maintenance', 'engine_tune_up',
        'electrical_repair', 'body_repair', 'accident_repair',
        'warranty_service', 'recall_service', 'inspection', 'custom_modification'
      ])
      .withMessage('Invalid service type'),
    body('scheduledDate')
      .isISO8601()
      .toDate()
      .withMessage('Invalid scheduled date'),
    body('serviceCenter.id')
      .trim()
      .isLength({ min: 1 })
      .withMessage('Service center ID is required')
  ],
  
  // Parameter validation
  mongoId: (paramName = 'id') => [
    param(paramName)
      .isMongoId()
      .withMessage(`Invalid ${paramName}`)
  ],
  
  // Query validation
  pagination: [
    query('page')
      .optional()
      .isInt({ min: 1 })
      .withMessage('Page must be a positive integer'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage('Limit must be between 1 and 100')
  ]
};

// Security headers configuration
const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
});

// Sanitize user input
const sanitizeInput = [
  mongoSanitize({
    replaceWith: '_',
    onSanitize: ({ req, key }) => {
      logger.audit.securityEvent('input_sanitized', req.user?._id, {
        key,
        ip: req.ip,
        endpoint: req.originalUrl
      });
    }
  })
];

// IP whitelist middleware (for admin endpoints)
const ipWhitelist = (allowedIPs = []) => {
  return (req, res, next) => {
    const clientIP = req.ip || req.connection.remoteAddress;
    
    if (allowedIPs.length > 0 && !allowedIPs.includes(clientIP)) {
      logger.audit.securityEvent('ip_blocked', req.user?._id, {
        ip: clientIP,
        endpoint: req.originalUrl
      });
      
      return res.status(403).json({
        success: false,
        message: 'Access denied from this IP address.'
      });
    }
    
    next();
  };
};

// Device fingerprinting middleware
const deviceFingerprint = (req, res, next) => {
  const userAgent = req.get('User-Agent');
  const acceptLanguage = req.get('Accept-Language');
  const acceptEncoding = req.get('Accept-Encoding');
  
  // Create a simple device fingerprint
  const fingerprint = Buffer.from(
    `${userAgent}|${acceptLanguage}|${acceptEncoding}|${req.ip}`
  ).toString('base64');
  
  req.deviceFingerprint = fingerprint;
  next();
};

// Suspicious activity detection
const detectSuspiciousActivity = (req, res, next) => {
  const suspiciousPatterns = [
    /script/i,
    /javascript/i,
    /vbscript/i,
    /onload/i,
    /onerror/i,
    /<script/i,
    /eval\(/i,
    /expression\(/i
  ];
  
  const checkValue = (value) => {
    if (typeof value === 'string') {
      return suspiciousPatterns.some(pattern => pattern.test(value));
    }
    if (typeof value === 'object' && value !== null) {
      return Object.values(value).some(checkValue);
    }
    return false;
  };
  
  const hasSuspiciousContent = 
    checkValue(req.body) || 
    checkValue(req.query) || 
    checkValue(req.params);
  
  if (hasSuspiciousContent) {
    logger.audit.securityEvent('suspicious_input_detected', req.user?._id, {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      endpoint: req.originalUrl,
      body: req.body,
      query: req.query,
      params: req.params
    });
    
    return res.status(400).json({
      success: false,
      message: 'Suspicious input detected.'
    });
  }
  
  next();
};

module.exports = {
  globalLimiter,
  authLimiter,
  vehicleActionLimiter,
  handleValidationErrors,
  validationRules,
  securityHeaders,
  sanitizeInput,
  ipWhitelist,
  deviceFingerprint,
  detectSuspiciousActivity
};