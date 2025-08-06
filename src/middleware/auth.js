const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../config/logger');

// Generate JWT token
const generateToken = (userId, role = 'rider') => {
  return jwt.sign(
    { userId, role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

// Generate refresh token
const generateRefreshToken = (userId) => {
  return jwt.sign(
    { userId, type: 'refresh' },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d' }
  );
};

// Middleware to authenticate JWT token
const authenticate = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No token provided.'
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Check if token is a refresh token
    if (decoded.type === 'refresh') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token type. Use access token.'
      });
    }

    const user = await User.findById(decoded.userId).select('-pinHash');
    
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token. User not found or inactive.'
      });
    }

    // Check if token exists in user's auth tokens
    const tokenExists = user.authTokens.some(tokenObj => tokenObj.token === token);
    if (!tokenExists) {
      return res.status(401).json({
        success: false,
        message: 'Token has been revoked.'
      });
    }

    req.user = user;
    req.token = token;
    
    // Log API access
    logger.audit.apiAccess(
      req.method,
      req.originalUrl,
      user._id,
      null,
      null
    );
    
    next();
  } catch (error) {
    logger.error('Authentication error:', error);
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token.'
      });
    }
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Token expired.'
      });
    }
    
    res.status(500).json({
      success: false,
      message: 'Authentication failed.'
    });
  }
};

// Middleware for optional authentication (for public endpoints that can benefit from user context)
const optionalAuth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return next();
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.userId).select('-pinHash');
    
    if (user && user.isActive) {
      req.user = user;
      req.token = token;
    }
    
    next();
  } catch (error) {
    // Silently continue without authentication for optional auth
    next();
  }
};

// Role-based access control middleware
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. Authentication required.'
      });
    }

    if (!roles.includes(req.user.role)) {
      logger.audit.securityEvent('unauthorized_access_attempt', req.user._id, {
        requiredRoles: roles,
        userRole: req.user.role,
        endpoint: req.originalUrl
      });
      
      return res.status(403).json({
        success: false,
        message: 'Access denied. Insufficient permissions.'
      });
    }

    next();
  };
};

// Middleware to check bike ownership or service center access
const checkBikeAccess = async (req, res, next) => {
  try {
    const bikeId = req.params.bikeId || req.body.bikeId;
    
    if (!bikeId) {
      return res.status(400).json({
        success: false,
        message: 'Bike ID is required.'
      });
    }

    const Bike = require('../models/Bike');
    const bike = await Bike.findById(bikeId);
    
    if (!bike) {
      return res.status(404).json({
        success: false,
        message: 'Bike not found.'
      });
    }

    // Allow access if user owns the bike or is admin/service_center
    const hasAccess = bike.userId.toString() === req.user._id.toString() || 
                     ['admin', 'service_center'].includes(req.user.role);
    
    if (!hasAccess) {
      logger.audit.securityEvent('unauthorized_bike_access', req.user._id, {
        bikeId,
        bikeOwner: bike.userId
      });
      
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to access this bike.'
      });
    }

    req.bike = bike;
    next();
  } catch (error) {
    logger.error('Bike access check error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify bike access.'
    });
  }
};

// Middleware to validate user owns the resource
const checkResourceOwnership = (model, idParam = 'id') => {
  return async (req, res, next) => {
    try {
      const resourceId = req.params[idParam];
      const Model = require(`../models/${model}`);
      
      const resource = await Model.findById(resourceId);
      
      if (!resource) {
        return res.status(404).json({
          success: false,
          message: `${model} not found.`
        });
      }

      // Check ownership (assuming resource has userId field)
      const hasAccess = resource.userId.toString() === req.user._id.toString() || 
                       ['admin'].includes(req.user.role);
      
      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You do not own this resource.'
        });
      }

      req[model.toLowerCase()] = resource;
      next();
    } catch (error) {
      logger.error(`${model} ownership check error:`, error);
      res.status(500).json({
        success: false,
        message: 'Failed to verify resource ownership.'
      });
    }
  };
};

// Middleware to limit requests per user
const userRateLimit = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  const requests = new Map();
  
  return (req, res, next) => {
    if (!req.user) return next();
    
    const userId = req.user._id.toString();
    const now = Date.now();
    const windowStart = now - windowMs;
    
    // Get user's request history
    let userRequests = requests.get(userId) || [];
    
    // Filter requests within the time window
    userRequests = userRequests.filter(timestamp => timestamp > windowStart);
    
    if (userRequests.length >= maxRequests) {
      logger.audit.securityEvent('rate_limit_exceeded', req.user._id, {
        endpoint: req.originalUrl,
        requestCount: userRequests.length
      });
      
      return res.status(429).json({
        success: false,
        message: 'Rate limit exceeded. Please try again later.',
        retryAfter: Math.ceil(windowMs / 1000)
      });
    }
    
    // Add current request
    userRequests.push(now);
    requests.set(userId, userRequests);
    
    // Clean up old entries periodically
    if (Math.random() < 0.01) { // 1% chance
      for (const [key, value] of requests.entries()) {
        const filtered = value.filter(timestamp => timestamp > windowStart);
        if (filtered.length === 0) {
          requests.delete(key);
        } else {
          requests.set(key, filtered);
        }
      }
    }
    
    next();
  };
};

module.exports = {
  generateToken,
  generateRefreshToken,
  authenticate,
  optionalAuth,
  authorize,
  checkBikeAccess,
  checkResourceOwnership,
  userRateLimit
};