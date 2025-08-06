const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  phone: {
    type: String,
    required: true,
    unique: true,
    match: /^[+]?[1-9][\d]{10,14}$/
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  },
  bikes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bike'
  }],
  pinHash: {
    type: String,
    required: true
  },
  preferences: {
    notifications: {
      push: { type: Boolean, default: true },
      sms: { type: Boolean, default: true },
      email: { type: Boolean, default: true }
    },
    privacy: {
      shareLocation: { type: Boolean, default: false },
      shareTrips: { type: Boolean, default: false },
      analytics: { type: Boolean, default: true }
    },
    units: {
      distance: { type: String, enum: ['km', 'miles'], default: 'km' },
      fuel: { type: String, enum: ['liters', 'gallons'], default: 'liters' },
      temperature: { type: String, enum: ['celsius', 'fahrenheit'], default: 'celsius' }
    }
  },
  authTokens: [{
    token: { type: String, required: true },
    deviceId: { type: String },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date }
  }],
  role: {
    type: String,
    enum: ['rider', 'service_center', 'admin'],
    default: 'rider'
  },
  lastLogin: {
    type: Date,
    default: Date.now
  },
  isActive: {
    type: Boolean,
    default: true
  },
  emergencyContacts: [{
    name: { type: String, required: true },
    phone: { type: String, required: true },
    relationship: { type: String }
  }]
}, {
  timestamps: true
});

// Indexes for performance
userSchema.index({ phone: 1 });
userSchema.index({ email: 1 });
userSchema.index({ 'authTokens.token': 1 });

// Hash PIN before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('pinHash')) return next();
  
  const rounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
  this.pinHash = await bcrypt.hash(this.pinHash, rounds);
  next();
});

// Compare PIN method
userSchema.methods.comparePin = async function(candidatePin) {
  return bcrypt.compare(candidatePin, this.pinHash);
};

// Remove expired tokens
userSchema.methods.removeExpiredTokens = function() {
  this.authTokens = this.authTokens.filter(tokenObj => 
    tokenObj.expiresAt > new Date()
  );
  return this.save();
};

// JSON transformation to hide sensitive data
userSchema.methods.toJSON = function() {
  const user = this.toObject();
  delete user.pinHash;
  delete user.authTokens;
  return user;
};

module.exports = mongoose.model('User', userSchema);