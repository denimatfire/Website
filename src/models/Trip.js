const mongoose = require('mongoose');

const tripSchema = new mongoose.Schema({
  bikeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bike',
    required: [true, 'Bike ID is required']
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required']
  },
  startTime: {
    type: Date,
    required: [true, 'Start time is required'],
    default: Date.now
  },
  endTime: {
    type: Date,
    validate: {
      validator: function(value) {
        return !value || value > this.startTime;
      },
      message: 'End time must be after start time'
    }
  },
  distance: {
    type: Number,
    default: 0,
    min: 0 // in km
  },
  duration: {
    type: Number,
    default: 0,
    min: 0 // in minutes
  },
  avgSpeed: {
    type: Number,
    default: 0,
    min: 0 // in km/h
  },
  maxSpeed: {
    type: Number,
    default: 0,
    min: 0 // in km/h
  },
  fuelConsumed: {
    type: Number,
    default: 0,
    min: 0 // in liters
  },
  startLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true
    },
    address: String,
    timestamp: Date
  },
  endLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
    },
    address: String,
    timestamp: Date
  },
  route: {
    type: {
      type: String,
      enum: ['LineString'],
      default: 'LineString'
    },
    coordinates: [[Number]] // Array of [longitude, latitude] pairs
  },
  harshEvents: [{
    type: {
      type: String,
      enum: ['harsh_braking', 'harsh_acceleration', 'sharp_turn', 'over_speed']
    },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    },
    location: {
      type: [Number], // [longitude, latitude]
      required: true
    },
    timestamp: {
      type: Date,
      required: true
    },
    value: Number // speed, g-force, etc.
  }],
  geoFence: {
    enabled: {
      type: Boolean,
      default: false
    },
    center: {
      type: [Number], // [longitude, latitude]
    },
    radius: {
      type: Number,
      min: 100 // minimum 100 meters
    },
    sensitivity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    },
    violations: [{
      timestamp: Date,
      location: [Number],
      distanceFromCenter: Number
    }]
  },
  liveShare: {
    active: {
      type: Boolean,
      default: false
    },
    shareCode: String,
    sharedWith: [{
      name: String,
      phone: String,
      notified: {
        type: Boolean,
        default: false
      }
    }],
    startedAt: Date,
    expiresAt: Date
  },
  stats: {
    idleTime: {
      type: Number,
      default: 0 // in minutes
    },
    movingTime: {
      type: Number,
      default: 0 // in minutes
    },
    stopCount: {
      type: Number,
      default: 0
    },
    nightRiding: {
      type: Boolean,
      default: false
    },
    weatherCondition: String,
    roadType: {
      highway: Number,
      city: Number,
      rural: Number
    }
  },
  drivingScore: {
    overall: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    acceleration: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    braking: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    cornering: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    speeding: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    }
  },
  isCompleted: {
    type: Boolean,
    default: false
  },
  notes: String,
  tags: [String] // e.g., ['commute', 'leisure', 'long-ride']
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Geospatial indexes
tripSchema.index({ startLocation: '2dsphere' });
tripSchema.index({ endLocation: '2dsphere' });
tripSchema.index({ route: '2dsphere' });

// Regular indexes for queries
tripSchema.index({ userId: 1, startTime: -1 });
tripSchema.index({ bikeId: 1, startTime: -1 });
tripSchema.index({ 'liveShare.shareCode': 1 });
tripSchema.index({ isCompleted: 1 });

// Virtual for trip duration in readable format
tripSchema.virtual('durationFormatted').get(function() {
  const hours = Math.floor(this.duration / 60);
  const minutes = this.duration % 60;
  return `${hours}h ${minutes}m`;
});

// Virtual for average fuel efficiency
tripSchema.virtual('fuelEfficiency').get(function() {
  if (this.fuelConsumed === 0 || this.distance === 0) return 0;
  return (this.distance / this.fuelConsumed).toFixed(2); // km/l
});

// Instance method to complete trip
tripSchema.methods.completeTrip = function(endLocation, endTime = new Date()) {
  this.endTime = endTime;
  this.endLocation = endLocation;
  this.duration = Math.floor((endTime - this.startTime) / (1000 * 60)); // minutes
  this.isCompleted = true;
  this.liveShare.active = false;
  
  // Calculate average speed
  if (this.duration > 0) {
    this.avgSpeed = (this.distance / (this.duration / 60)).toFixed(2);
  }
  
  return this.save();
};

// Instance method to start live sharing
tripSchema.methods.startLiveShare = function(contacts = [], duration = 8) {
  const shareCode = Math.random().toString(36).substring(2, 8).toUpperCase();
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + duration);
  
  this.liveShare = {
    active: true,
    shareCode,
    sharedWith: contacts,
    startedAt: new Date(),
    expiresAt
  };
  
  return this.save();
};

// Instance method to stop live sharing
tripSchema.methods.stopLiveShare = function() {
  this.liveShare.active = false;
  return this.save();
};

// Instance method to add harsh event
tripSchema.methods.addHarshEvent = function(type, location, severity = 'medium', value = null) {
  this.harshEvents.push({
    type,
    severity,
    location,
    timestamp: new Date(),
    value
  });
  
  // Recalculate driving score
  this.calculateDrivingScore();
  
  return this.save();
};

// Instance method to calculate driving score
tripSchema.methods.calculateDrivingScore = function() {
  const harshEventCount = this.harshEvents.length;
  const tripDuration = this.duration || 1; // Avoid division by zero
  
  // Base scores
  let accelerationScore = 100;
  let brakingScore = 100;
  let corneringScore = 100;
  let speedingScore = 100;
  
  // Deduct points for harsh events
  this.harshEvents.forEach(event => {
    const penalty = event.severity === 'high' ? 15 : event.severity === 'medium' ? 10 : 5;
    
    switch (event.type) {
      case 'harsh_acceleration':
        accelerationScore = Math.max(0, accelerationScore - penalty);
        break;
      case 'harsh_braking':
        brakingScore = Math.max(0, brakingScore - penalty);
        break;
      case 'sharp_turn':
        corneringScore = Math.max(0, corneringScore - penalty);
        break;
      case 'over_speed':
        speedingScore = Math.max(0, speedingScore - penalty);
        break;
    }
  });
  
  // Calculate overall score
  const overallScore = Math.round((accelerationScore + brakingScore + corneringScore + speedingScore) / 4);
  
  this.drivingScore = {
    overall: overallScore,
    acceleration: accelerationScore,
    braking: brakingScore,
    cornering: corneringScore,
    speeding: speedingScore
  };
};

// Static method to find user's recent trips
tripSchema.statics.findRecentByUser = function(userId, limit = 10) {
  return this.find({ userId, isCompleted: true })
    .sort({ startTime: -1 })
    .limit(limit)
    .populate('bikeId', 'model vin');
};

// Static method to find active live shares
tripSchema.statics.findActiveLiveShares = function() {
  return this.find({
    'liveShare.active': true,
    'liveShare.expiresAt': { $gt: new Date() }
  });
};

// Static method to find trip by share code
tripSchema.statics.findByShareCode = function(shareCode) {
  return this.findOne({
    'liveShare.shareCode': shareCode,
    'liveShare.active': true,
    'liveShare.expiresAt': { $gt: new Date() }
  }).populate('userId', 'name phone').populate('bikeId', 'model');
};

module.exports = mongoose.model('Trip', tripSchema);