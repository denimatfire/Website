const express = require('express');
const router = express.Router();
const { authenticate, optionalAuth } = require('../middleware/auth');
const { validationRules, handleValidationErrors } = require('../middleware/security');
const {
  getTrips,
  getTripDetail,
  startLiveShare,
  setGeoFence,
  getBikeLocation,
  getLiveTrip,
  startTrip,
  endTrip
} = require('../controllers/navigationController');

// Get user trips
router.get('/trips/:userId',
  authenticate,
  validationRules.mongoId('userId'),
  validationRules.pagination,
  handleValidationErrors,
  getTrips
);

// Get trip detail
router.get('/trip/:tripId',
  authenticate,
  validationRules.mongoId('tripId'),
  handleValidationErrors,
  getTripDetail
);

// Start live sharing
router.post('/live-share/:tripId',
  authenticate,
  validationRules.mongoId('tripId'),
  handleValidationErrors,
  startLiveShare
);

// Set geofence
router.post('/geo-fence',
  authenticate,
  validationRules.mongoId('bikeId'),
  handleValidationErrors,
  setGeoFence
);

// Get bike location
router.get('/bike-location/:bikeId',
  authenticate,
  validationRules.mongoId('bikeId'),
  handleValidationErrors,
  getBikeLocation
);

// Public live trip endpoint
router.get('/live/:shareCode',
  optionalAuth,
  getLiveTrip
);

// Start trip
router.post('/trip/start',
  authenticate,
  validationRules.tripStart,
  handleValidationErrors,
  startTrip
);

// End trip
router.post('/trip/:tripId/end',
  authenticate,
  validationRules.mongoId('tripId'),
  handleValidationErrors,
  endTrip
);

module.exports = router;