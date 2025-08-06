const jwt = require('../utils/jwt');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * Extract token from request headers
 * @param {Object} req - Express request object
 * @returns {string|null} Token or null if not found
 */
const extractToken = (req) => {
  const authHeader = req.headers.authorization;
  
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  
  // Also check query parameter for WebSocket connections
  if (req.query && req.query.token) {
    return req.query.token;
  }
  
  return null;
};

/**
 * Basic authentication middleware
 * Verifies JWT token and attaches user info to request
 */
const authenticate = async (req, res, next) => {
  try {
    const token = extractToken(req);
    
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access token required',
        code: 'TOKEN_MISSING'
      });
    }

    // Verify token
    const decoded = jwt.verifyAccessToken(token);
    
    // Find user in database
    const user = await User.findById(decoded.userId).select('-pinHash');
    
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    if (!user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated',
        code: 'ACCOUNT_DEACTIVATED'
      });
    }

    // Check if token exists in user's active tokens
    const tokenExists = user.authTokens.some(tokenObj => 
      tokenObj.token === token && tokenObj.expiresAt > new Date()
    );

    if (!tokenExists) {
      return res.status(401).json({
        success: false,
        message: 'Token is invalid or expired',
        code: 'TOKEN_INVALID'
      });
    }

    // Attach user and token info to request
    req.user = user;
    req.token = token;
    req.tokenPayload = decoded;
    
    // Update last login time
    user.lastLogin = new Date();
    await user.save();

    next();
  } catch (error) {
    logger.error('Authentication error:', error);
    
    let message = 'Authentication failed';
    let code = 'AUTH_FAILED';
    
    if (error.message.includes('expired')) {
      message = 'Token expired';
      code = 'TOKEN_EXPIRED';
    } else if (error.message.includes('invalid')) {
      message = 'Invalid token';
      code = 'TOKEN_INVALID';
    }
    
    return res.status(401).json({
      success: false,
      message,
      code
    });
  }
};

/**
 * Optional authentication middleware
 * Attaches user info if token is present and valid, but doesn't fail if missing
 */
const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    
    if (!token) {
      return next();
    }

    const decoded = jwt.verifyAccessToken(token);
    const user = await User.findById(decoded.userId).select('-pinHash');
    
    if (user && user.isActive) {
      const tokenExists = user.authTokens.some(tokenObj => 
        tokenObj.token === token && tokenObj.expiresAt > new Date()
      );

      if (tokenExists) {
        req.user = user;
        req.token = token;
        req.tokenPayload = decoded;
      }
    }

    next();
  } catch (error) {
    // Silently fail for optional auth
    next();
  }
};

/**
 * Role-based authorization middleware
 * @param {string|Array} allowedRoles - Single role or array of allowed roles
 */
const authorize = (allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }

    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions',
        code: 'INSUFFICIENT_PERMISSIONS'
      });
    }

    next();
  };
};

/**
 * Bike ownership verification middleware
 * Verifies that the user owns the bike specified in params
 * @param {string} paramName - Parameter name containing bike ID (default: 'bikeId')
 */
const verifyBikeOwnership = (paramName = 'bikeId') => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required',
          code: 'AUTH_REQUIRED'
        });
      }

      const bikeId = req.params[paramName];
      
      if (!bikeId) {
        return res.status(400).json({
          success: false,
          message: `${paramName} parameter is required`,
          code: 'BIKE_ID_REQUIRED'
        });
      }

      // Check if user owns this bike
      const userBikes = req.user.bikes.map(id => id.toString());
      
      if (!userBikes.includes(bikeId)) {
        return res.status(403).json({
          success: false,
          message: 'You do not have access to this bike',
          code: 'BIKE_ACCESS_DENIED'
        });
      }

      next();
    } catch (error) {
      logger.error('Bike ownership verification error:', error);
      return res.status(500).json({
        success: false,
        message: 'Server error during authorization',
        code: 'SERVER_ERROR'
      });
    }
  };
};

/**
 * Device verification middleware
 * Ensures the request comes from the same device that was used for authentication
 */
const verifyDevice = (req, res, next) => {
  const deviceId = req.headers['x-device-id'];
  
  if (!deviceId) {
    return res.status(400).json({
      success: false,
      message: 'Device ID header is required',
      code: 'DEVICE_ID_REQUIRED'
    });
  }

  if (req.tokenPayload && req.tokenPayload.deviceId !== deviceId) {
    return res.status(403).json({
      success: false,
      message: 'Device mismatch',
      code: 'DEVICE_MISMATCH'
    });
  }

  next();
};

/**
 * Rate limiting by user
 * Additional rate limiting based on user ID
 */
const userRateLimit = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  const userRequests = new Map();

  return (req, res, next) => {
    if (!req.user) {
      return next();
    }

    const userId = req.user._id.toString();
    const now = Date.now();
    const windowStart = now - windowMs;

    // Clean old entries
    if (userRequests.has(userId)) {
      const requests = userRequests.get(userId).filter(time => time > windowStart);
      userRequests.set(userId, requests);
    } else {
      userRequests.set(userId, []);
    }

    const requests = userRequests.get(userId);

    if (requests.length >= maxRequests) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests from this user',
        code: 'USER_RATE_LIMIT_EXCEEDED',
        retryAfter: Math.ceil(windowMs / 1000)
      });
    }

    requests.push(now);
    userRequests.set(userId, requests);

    next();
  };
};

/**
 * Audit middleware
 * Logs important user actions for security auditing
 */
const auditLog = (action) => {
  return (req, res, next) => {
    const originalSend = res.send;
    
    res.send = function(data) {
      // Log after response is sent
      setImmediate(() => {
        if (req.user && res.statusCode < 400) {
          logger.info('User action audit', {
            userId: req.user._id,
            action,
            method: req.method,
            path: req.path,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
            deviceId: req.headers['x-device-id'],
            timestamp: new Date().toISOString()
          });
        }
      });
      
      return originalSend.call(this, data);
    };

    next();
  };
};

module.exports = {
  authenticate,
  optionalAuth,
  authorize,
  verifyBikeOwnership,
  verifyDevice,
  userRateLimit,
  auditLog,
  extractToken
};