const express = require('express');
const router = express.Router();
const { authenticate, generateToken, generateRefreshToken } = require('../middleware/auth');
const { authLimiter, validationRules, handleValidationErrors } = require('../middleware/security');
const User = require('../models/User');
const logger = require('../config/logger');

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - email
 *               - phone
 *               - pin
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               phone:
 *                 type: string
 *               pin:
 *                 type: string
 *     responses:
 *       201:
 *         description: User registered successfully
 */
router.post('/register',
  authLimiter,
  validationRules.userRegistration,
  handleValidationErrors,
  async (req, res) => {
    try {
      const { name, email, phone, pin } = req.body;

      // Check if user already exists
      const existingUser = await User.findOne({
        $or: [{ email }, { phone }]
      });

      if (existingUser) {
        return res.status(409).json({
          success: false,
          message: 'User already exists with this email or phone'
        });
      }

      // Create new user
      const user = new User({
        name,
        email,
        phone,
        pinHash: pin // Will be hashed by pre-save middleware
      });

      await user.save();

      // Generate tokens
      const accessToken = generateToken(user._id, user.role);
      const refreshToken = generateRefreshToken(user._id);

      // Save token to user
      await user.addAuthToken(accessToken, req.deviceFingerprint, req.get('User-Agent'));

      logger.audit.authEvent('user_registered', user._id, {
        email: user.email,
        ip: req.ip
      });

      res.status(201).json({
        success: true,
        message: 'User registered successfully',
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role
          },
          tokens: {
            accessToken,
            refreshToken,
            expiresIn: process.env.JWT_EXPIRES_IN || '7d'
          }
        }
      });

    } catch (error) {
      logger.error('Registration error:', error);
      res.status(500).json({
        success: false,
        message: 'Registration failed'
      });
    }
  }
);

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - pin
 *             properties:
 *               email:
 *                 type: string
 *               pin:
 *                 type: string
 *     responses:
 *       200:
 *         description: Login successful
 */
router.post('/login',
  authLimiter,
  validationRules.userLogin,
  handleValidationErrors,
  async (req, res) => {
    try {
      const { email, pin } = req.body;

      // Find user and verify credentials
      const user = await User.findByCredentials(email, pin);

      // Generate tokens
      const accessToken = generateToken(user._id, user.role);
      const refreshToken = generateRefreshToken(user._id);

      // Save token and update last login
      await user.addAuthToken(accessToken, req.deviceFingerprint, req.get('User-Agent'));
      user.lastLogin = new Date();
      await user.save();

      logger.audit.authEvent('user_login', user._id, {
        email: user.email,
        ip: req.ip
      });

      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            preferences: user.preferences
          },
          tokens: {
            accessToken,
            refreshToken,
            expiresIn: process.env.JWT_EXPIRES_IN || '7d'
          }
        }
      });

    } catch (error) {
      logger.error('Login error:', error);
      res.status(401).json({
        success: false,
        message: error.message || 'Login failed'
      });
    }
  }
);

/**
 * @swagger
 * /api/auth/logout:
 *   post:
 *     summary: Logout user
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logout successful
 */
router.post('/logout',
  authenticate,
  async (req, res) => {
    try {
      await req.user.removeAuthToken(req.token);

      logger.audit.authEvent('user_logout', req.user._id, {
        ip: req.ip
      });

      res.status(200).json({
        success: true,
        message: 'Logout successful'
      });

    } catch (error) {
      logger.error('Logout error:', error);
      res.status(500).json({
        success: false,
        message: 'Logout failed'
      });
    }
  }
);

/**
 * @swagger
 * /api/auth/me:
 *   get:
 *     summary: Get current user profile
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile retrieved
 */
router.get('/me',
  authenticate,
  async (req, res) => {
    try {
      res.status(200).json({
        success: true,
        data: {
          user: req.user
        }
      });
    } catch (error) {
      logger.error('Get profile error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch profile'
      });
    }
  }
);

module.exports = router;