const mongoose = require('mongoose');

const harshEventSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['harsh_braking', 'harsh_acceleration', 'sharp_turn', 'overspeed'],
    required: true
  },
  severity: {
    type: String,
    enum: ['mild', 'moderate', 'severe'],
    default: 'moderate'
  },
  location: {
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    address: String
  },
  speed: Number,
  timestamp: {
    type: Date,
    default: Date.now
  }
});

const tripPointSchema = new mongoose.Schema({
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  speed: { type: Number, default: 0 },
  altitude: Number,
  heading: Number,
  timestamp: { type: Date, required: true }
}, { _id: false });

const tripSchema = new mongoose.Schema({
  bikeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bike',
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  startTime: {
    type: Date,
    required: true
  },
  endTime: Date,
  startLocation: {
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    address: String
  },
  endLocation: {
    latitude: Number,
    longitude: Number,
    address: String
  },
  distance: {
    type: Number,
    default: 0,
    min: 0
  },
  duration: {
    type: Number, // in minutes
    default: 0,
    min: 0
  },
  avgSpeed: {
    type: Number,
    default: 0,
    min: 0
  },
  maxSpeed: {
    type: Number,
    default: 0,
    min: 0
  },
  fuelConsumed: {
    type: Number,
    default: 0,
    min: 0
  },
  fuelEfficiency: {
    type: Number, // km/l or mpg
    default: 0,
    min: 0
  },
  harshEvents: [harshEventSchema],
  mapTrace: [tripPointSchema],
  status: {
    type: String,
    enum: ['ongoing', 'completed', 'paused', 'cancelled'],
    default: 'ongoing'
  },
  geoFence: {
    enabled: { type: Boolean, default: false },
    radius: { type: Number, default: 500 },
    centerLat: Number,
    centerLng: Number,
    sensitivity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    },
    breaches: [{
      timestamp: Date,
      location: {
        latitude: Number,
        longitude: Number
      },
      distance: Number // distance from geofence center
    }]
  },
  liveShareActive: {
    type: Boolean,
    default: false
  },
  liveShareToken: String,
  liveShareExpiry: Date,
  sharedWith: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    name: String,
    phone: String,
    sharedAt: {
      type: Date,
      default: Date.now
    }
  }],
  weatherConditions: {
    temperature: Number,
    humidity: Number,
    windSpeed: Number,
    condition: String, // sunny, rainy, cloudy, etc.
    visibility: Number
  },
  analytics: {
    ecoScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 0
    },
    safetyScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    idleTime: { type: Number, default: 0 }, // in minutes
    trafficCondition: {
      type: String,
      enum: ['light', 'moderate', 'heavy', 'unknown'],
      default: 'unknown'
    }
  },
  tags: [String], // business, leisure, commute, etc.
  notes: String,
  isPrivate: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Indexes for performance
tripSchema.index({ bikeId: 1, startTime: -1 });
tripSchema.index({ userId: 1, startTime: -1 });
tripSchema.index({ status: 1 });
tripSchema.index({ liveShareToken: 1 });
tripSchema.index({ startTime: -1 });

// Virtual for trip duration in readable format
tripSchema.virtual('durationFormatted').get(function() {
  if (!this.duration) return '0 min';
  
  const hours = Math.floor(this.duration / 60);
  const minutes = this.duration % 60;
  
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
});

// Virtual for harsh events count by type
tripSchema.virtual('harshEventsCount').get(function() {
  const counts = {};
  this.harshEvents.forEach(event => {
    counts[event.type] = (counts[event.type] || 0) + 1;
  });
  return counts;
});

// Method to calculate eco score based on harsh events and fuel efficiency
tripSchema.methods.calculateEcoScore = function() {
  let score = 100;
  
  // Deduct points for harsh events
  const harshEventsPenalty = this.harshEvents.length * 5;
  score -= Math.min(harshEventsPenalty, 50);
  
  // Adjust based on fuel efficiency (assuming good efficiency is > 30 km/l)
  if (this.fuelEfficiency > 0) {
    if (this.fuelEfficiency < 20) score -= 20;
    else if (this.fuelEfficiency < 30) score -= 10;
    else if (this.fuelEfficiency > 40) score += 10;
  }
  
  // Ensure score is between 0 and 100
  this.analytics.ecoScore = Math.max(0, Math.min(100, score));
  return this.analytics.ecoScore;
};

// Method to calculate safety score based on harsh events
tripSchema.methods.calculateSafetyScore = function() {
  let score = 100;
  
  // Deduct points based on harsh events severity
  this.harshEvents.forEach(event => {
    switch (event.severity) {
      case 'mild': score -= 2; break;
      case 'moderate': score -= 5; break;
      case 'severe': score -= 10; break;
    }
  });
  
  // Additional penalty for overspeed events
  const overspeedEvents = this.harshEvents.filter(e => e.type === 'overspeed');
  score -= overspeedEvents.length * 3;
  
  this.analytics.safetyScore = Math.max(0, score);
  return this.analytics.safetyScore;
};

// Method to end trip and calculate final stats
tripSchema.methods.endTrip = function(endLocation) {
  this.endTime = new Date();
  this.endLocation = endLocation;
  this.status = 'completed';
  
  // Calculate duration
  this.duration = Math.round((this.endTime - this.startTime) / (1000 * 60));
  
  // Calculate scores
  this.calculateEcoScore();
  this.calculateSafetyScore();
  
  // Disable live share
  this.liveShareActive = false;
  this.liveShareToken = null;
  this.liveShareExpiry = null;
  
  return this.save();
};

// Method to generate live share token
tripSchema.methods.generateLiveShareToken = function(expiryHours = 24) {
  const crypto = require('crypto');
  this.liveShareToken = crypto.randomBytes(32).toString('hex');
  this.liveShareExpiry = new Date(Date.now() + (expiryHours * 60 * 60 * 1000));
  this.liveShareActive = true;
  return this.save();
};

// Method to add trip point to trace
tripSchema.methods.addTracePoint = function(pointData) {
  // Limit trace points to prevent document size issues
  if (this.mapTrace.length >= 1000) {
    // Keep every 2nd point when limit reached
    this.mapTrace = this.mapTrace.filter((_, index) => index % 2 === 0);
  }
  
  this.mapTrace.push({
    ...pointData,
    timestamp: pointData.timestamp || new Date()
  });
  
  return this.save();
};

module.exports = mongoose.model('Trip', tripSchema);