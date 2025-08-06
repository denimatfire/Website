const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
  bookingId: {
    type: String,
    required: true,
    unique: true,
    uppercase: true
  },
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
  serviceCenter: {
    id: { type: String, required: true },
    name: { type: String, required: true },
    address: { type: String, required: true },
    phone: { type: String, required: true },
    email: String,
    location: {
      latitude: Number,
      longitude: Number
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: 5
    }
  },
  serviceType: {
    type: String,
    enum: ['routine_maintenance', 'oil_change', 'brake_service', 'tire_replacement', 'battery_service', 'chain_maintenance', 'engine_service', 'electrical_repair', 'body_repair', 'warranty_service', 'recall_service', 'custom_service'],
    required: true
  },
  scheduledDate: {
    type: Date,
    required: true
  },
  scheduledTime: {
    type: String,
    required: true,
    match: /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/
  },
  actualStartTime: Date,
  actualEndTime: Date,
  status: {
    type: String,
    enum: ['scheduled', 'confirmed', 'in_progress', 'waiting_parts', 'completed', 'cancelled', 'no_show'],
    default: 'scheduled'
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  estimatedDuration: {
    type: Number, // in minutes
    default: 60
  },
  actualDuration: Number, // in minutes
  odometer: {
    type: Number,
    min: 0
  },
  services: [{
    name: { type: String, required: true },
    description: String,
    category: {
      type: String,
      enum: ['engine', 'transmission', 'brakes', 'suspension', 'electrical', 'body', 'tires', 'fluids', 'filters', 'other']
    },
    cost: {
      labor: { type: Number, default: 0 },
      parts: { type: Number, default: 0 },
      total: { type: Number, default: 0 }
    },
    warranty: {
      duration: Number, // in months
      description: String
    },
    completed: { type: Boolean, default: false }
  }],
  parts: [{
    partNumber: String,
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    warranty: {
      duration: Number, // in months
      description: String
    },
    isGenuine: { type: Boolean, default: true }
  }],
  totalCost: {
    labor: { type: Number, default: 0 },
    parts: { type: Number, default: 0 },
    taxes: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    total: { type: Number, default: 0 }
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'partial', 'paid', 'refunded'],
    default: 'pending'
  },
  paymentMethod: {
    type: String,
    enum: ['cash', 'card', 'upi', 'net_banking', 'wallet']
  },
  technician: {
    id: String,
    name: String,
    certification: String,
    experience: Number // in years
  },
  customerNotes: String,
  technicianNotes: String,
  internalNotes: String,
  photos: [{
    url: String,
    description: String,
    type: {
      type: String,
      enum: ['before', 'during', 'after', 'issue', 'repair']
    },
    uploadedAt: { type: Date, default: Date.now }
  }],
  documents: [{
    type: {
      type: String,
      enum: ['invoice', 'warranty_card', 'job_card', 'estimate', 'receipt']
    },
    url: String,
    uploadedAt: { type: Date, default: Date.now }
  }],
  feedback: {
    rating: {
      overall: { type: Number, min: 1, max: 5 },
      service: { type: Number, min: 1, max: 5 },
      timeliness: { type: Number, min: 1, max: 5 },
      staff: { type: Number, min: 1, max: 5 },
      facility: { type: Number, min: 1, max: 5 }
    },
    comments: String,
    wouldRecommend: Boolean,
    submittedAt: Date
  },
  followUp: {
    required: { type: Boolean, default: false },
    scheduledDate: Date,
    completed: { type: Boolean, default: false },
    notes: String
  },
  reminders: [{
    type: {
      type: String,
      enum: ['appointment', 'pickup', 'payment', 'follow_up']
    },
    scheduledAt: Date,
    sent: { type: Boolean, default: false },
    sentAt: Date,
    method: {
      type: String,
      enum: ['sms', 'email', 'push', 'call']
    }
  }],
  isWarrantyService: {
    type: Boolean,
    default: false
  },
  warrantyClaimNumber: String,
  nextServiceDue: {
    date: Date,
    odometer: Number,
    type: String
  }
}, {
  timestamps: true
});

// Indexes for performance
serviceSchema.index({ bookingId: 1 });
serviceSchema.index({ bikeId: 1, scheduledDate: -1 });
serviceSchema.index({ userId: 1, scheduledDate: -1 });
serviceSchema.index({ status: 1, scheduledDate: 1 });
serviceSchema.index({ 'serviceCenter.id': 1, scheduledDate: 1 });

// Generate booking ID before saving
serviceSchema.pre('save', function(next) {
  if (!this.bookingId) {
    const timestamp = Date.now().toString().slice(-6);
    const random = Math.random().toString(36).substr(2, 4).toUpperCase();
    this.bookingId = `RE${timestamp}${random}`;
  }
  
  // Calculate total cost
  this.totalCost.labor = this.services.reduce((sum, service) => sum + service.cost.labor, 0);
  this.totalCost.parts = this.parts.reduce((sum, part) => sum + part.totalPrice, 0);
  this.totalCost.total = this.totalCost.labor + this.totalCost.parts + this.totalCost.taxes - this.totalCost.discount;
  
  next();
});

// Virtual for service duration in readable format
serviceSchema.virtual('durationFormatted').get(function() {
  if (!this.actualDuration) return null;
  
  const hours = Math.floor(this.actualDuration / 60);
  const minutes = this.actualDuration % 60;
  
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
});

// Virtual for service completion percentage
serviceSchema.virtual('completionPercentage').get(function() {
  if (this.services.length === 0) return 0;
  
  const completedServices = this.services.filter(service => service.completed).length;
  return Math.round((completedServices / this.services.length) * 100);
});

// Method to start service
serviceSchema.methods.startService = function() {
  this.status = 'in_progress';
  this.actualStartTime = new Date();
  return this.save();
};

// Method to complete service
serviceSchema.methods.completeService = function() {
  this.status = 'completed';
  this.actualEndTime = new Date();
  
  if (this.actualStartTime) {
    this.actualDuration = Math.round((this.actualEndTime - this.actualStartTime) / (1000 * 60));
  }
  
  // Mark all services as completed
  this.services.forEach(service => {
    service.completed = true;
  });
  
  return this.save();
};

// Method to cancel service
serviceSchema.methods.cancelService = function(reason) {
  this.status = 'cancelled';
  this.technicianNotes = this.technicianNotes ? 
    `${this.technicianNotes}\n\nCancelled: ${reason}` : 
    `Cancelled: ${reason}`;
  return this.save();
};

// Method to add service item
serviceSchema.methods.addService = function(serviceData) {
  this.services.push(serviceData);
  return this.save();
};

// Method to add part
serviceSchema.methods.addPart = function(partData) {
  partData.totalPrice = partData.quantity * partData.unitPrice;
  this.parts.push(partData);
  return this.save();
};

// Method to update status
serviceSchema.methods.updateStatus = function(newStatus, notes = null) {
  this.status = newStatus;
  
  if (notes) {
    this.technicianNotes = this.technicianNotes ? 
      `${this.technicianNotes}\n\n${new Date().toISOString()}: ${notes}` : 
      `${new Date().toISOString()}: ${notes}`;
  }
  
  return this.save();
};

// Method to submit feedback
serviceSchema.methods.submitFeedback = function(feedbackData) {
  this.feedback = {
    ...feedbackData,
    submittedAt: new Date()
  };
  return this.save();
};

// Static method to get service statistics
serviceSchema.statics.getServiceStats = function(serviceCenterId, startDate, endDate) {
  return this.aggregate([
    {
      $match: {
        'serviceCenter.id': serviceCenterId,
        scheduledDate: {
          $gte: startDate,
          $lte: endDate
        }
      }
    },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        totalRevenue: { $sum: '$totalCost.total' },
        avgDuration: { $avg: '$actualDuration' },
        avgRating: { $avg: '$feedback.rating.overall' }
      }
    }
  ]);
};

module.exports = mongoose.model('Service', serviceSchema);