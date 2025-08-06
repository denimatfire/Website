const express = require('express');
const router = express.Router();

// Middleware
const { authenticate, checkBikeAccess } = require('../middleware/auth');
const { validationRules, handleValidationErrors, vehicleActionLimiter } = require('../middleware/security');

// Controllers
const {
  getBikeStatus,
  quickAction,
  getAlerts,
  getOTAStatus,
  acknowledgeAlert,
  dismissAlert
} = require('../controllers/homeController');

/**
 * @swagger
 * /api/home/bike-status/{userId}:
 *   get:
 *     summary: Get bike status for user's dashboard
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         description: User ID
 *     responses:
 *       200:
 *         description: Bike status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     userId:
 *                       type: string
 *                     bikes:
 *                       type: array
 *                       items:
 *                         type: object
 *                     summary:
 *                       type: object
 */
router.get('/bike-status/:userId', 
  authenticate,
  validationRules.mongoId('userId'),
  handleValidationErrors,
  getBikeStatus
);

/**
 * @swagger
 * /api/home/quick-action:
 *   post:
 *     summary: Execute quick actions on bike
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - action
 *               - bikeId
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [toggle_vacation_mode, share_live_location, toggle_geofence, emergency_immobilize, find_my_bike]
 *               bikeId:
 *                 type: string
 *               params:
 *                 type: object
 *     responses:
 *       200:
 *         description: Quick action executed successfully
 */
router.post('/quick-action',
  authenticate,
  vehicleActionLimiter,
  [
    validationRules.mongoId('bikeId').custom((value, { req }) => {
      req.params.bikeId = value;
      return true;
    }),
    ...validationRules.mongoId('bikeId')
  ],
  handleValidationErrors,
  quickAction
);

/**
 * @swagger
 * /api/home/alerts/{userId}:
 *   get:
 *     summary: Get alerts for user
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [low, medium, high, critical]
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, acknowledged, resolved, dismissed]
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 20
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *     responses:
 *       200:
 *         description: Alerts retrieved successfully
 */
router.get('/alerts/:userId',
  authenticate,
  validationRules.mongoId('userId'),
  validationRules.pagination,
  handleValidationErrors,
  getAlerts
);

/**
 * @swagger
 * /api/home/ota-status/{bikeId}:
 *   get:
 *     summary: Get OTA update status for bike
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: bikeId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OTA status retrieved successfully
 */
router.get('/ota-status/:bikeId',
  authenticate,
  validationRules.mongoId('bikeId'),
  handleValidationErrors,
  getOTAStatus
);

/**
 * @swagger
 * /api/home/alerts/{alertId}/acknowledge:
 *   put:
 *     summary: Acknowledge an alert
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: alertId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Alert acknowledged successfully
 */
router.put('/alerts/:alertId/acknowledge',
  authenticate,
  validationRules.mongoId('alertId'),
  handleValidationErrors,
  acknowledgeAlert
);

/**
 * @swagger
 * /api/home/alerts/{alertId}/dismiss:
 *   put:
 *     summary: Dismiss an alert
 *     tags: [Home]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: alertId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Alert dismissed successfully
 */
router.put('/alerts/:alertId/dismiss',
  authenticate,
  validationRules.mongoId('alertId'),
  handleValidationErrors,
  dismissAlert
);

module.exports = router;