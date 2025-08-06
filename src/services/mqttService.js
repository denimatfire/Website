const mqtt = require('mqtt');
const Bike = require('../models/Bike');
const Alert = require('../models/Alert');
const { cache } = require('../config/redis');
const logger = require('../config/logger');

class MQTTService {
  constructor() {
    this.client = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
  }

  async connect() {
    try {
      const options = {
        host: process.env.MQTT_HOST || 'localhost',
        port: process.env.MQTT_PORT || 1883,
        username: process.env.MQTT_USERNAME,
        password: process.env.MQTT_PASSWORD,
        clientId: `re-companion-${Date.now()}`,
        clean: true,
        reconnectPeriod: 5000,
        connectTimeout: 30000
      };

      this.client = mqtt.connect(process.env.MQTT_BROKER_URL || 'mqtt://localhost:1883', options);

      this.client.on('connect', () => {
        logger.info('MQTT Client connected successfully');
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.setupSubscriptions();
      });

      this.client.on('error', (error) => {
        logger.error('MQTT Client error:', error);
        this.isConnected = false;
      });

      this.client.on('offline', () => {
        logger.warn('MQTT Client offline');
        this.isConnected = false;
      });

      this.client.on('reconnect', () => {
        this.reconnectAttempts++;
        if (this.reconnectAttempts <= this.maxReconnectAttempts) {
          logger.info(`MQTT Client reconnecting... Attempt ${this.reconnectAttempts}`);
        } else {
          logger.error('MQTT max reconnection attempts reached');
          this.client.end();
        }
      });

      this.client.on('message', this.handleMessage.bind(this));

      return this.client;
    } catch (error) {
      logger.error('Failed to connect to MQTT broker:', error);
      throw error;
    }
  }

  setupSubscriptions() {
    // Subscribe to vehicle telemetry topics
    const topics = [
      'vehicles/+/telemetry',      // Real-time vehicle data
      'vehicles/+/location',       // GPS location updates
      'vehicles/+/alerts',         // Vehicle-generated alerts
      'vehicles/+/diagnostics',    // Diagnostic data
      'vehicles/+/ota',           // OTA update status
      'vehicles/+/events'         // Driving events
    ];

    topics.forEach(topic => {
      this.client.subscribe(topic, (err) => {
        if (err) {
          logger.error(`Failed to subscribe to ${topic}:`, err);
        } else {
          logger.info(`Subscribed to MQTT topic: ${topic}`);
        }
      });
    });
  }

  async handleMessage(topic, message) {
    try {
      const data = JSON.parse(message.toString());
      const topicParts = topic.split('/');
      const vin = topicParts[1];
      const messageType = topicParts[2];

      logger.debug(`Received MQTT message: ${topic}`, data);

      // Find bike by VIN
      const bike = await Bike.findOne({ vin: vin.toUpperCase() });
      if (!bike) {
        logger.warn(`Received data for unknown bike VIN: ${vin}`);
        return;
      }

      switch (messageType) {
        case 'telemetry':
          await this.handleTelemetryData(bike, data);
          break;
        case 'location':
          await this.handleLocationData(bike, data);
          break;
        case 'alerts':
          await this.handleAlertData(bike, data);
          break;
        case 'diagnostics':
          await this.handleDiagnosticData(bike, data);
          break;
        case 'ota':
          await this.handleOTAData(bike, data);
          break;
        case 'events':
          await this.handleEventData(bike, data);
          break;
        default:
          logger.warn(`Unknown message type: ${messageType}`);
      }
    } catch (error) {
      logger.error(`Error processing MQTT message from topic ${topic}:`, error);
    }
  }

  async handleTelemetryData(bike, data) {
    // Update bike's current status
    bike.currentStatus = {
      ...bike.currentStatus,
      ignition: data.ignition,
      fuelLevel: data.fuelLevel,
      batteryLevel: data.batteryLevel,
      speed: data.speed,
      rpm: data.rpm,
      engineTemp: data.engineTemp,
      odometer: data.odometer,
      connectionStatus: 'connected',
      lastSeen: new Date()
    };

    // Update tire pressure if provided
    if (data.tirePressure) {
      bike.currentStatus.tirePressure = data.tirePressure;
    }

    await bike.save();

    // Cache the status for quick access
    await cache.setVehicleStatus(bike._id, bike.currentStatus, 300);

    // Check for alert conditions
    await this.checkAlertConditions(bike, data);

    logger.debug(`Updated telemetry for bike ${bike.vin}`);
  }

  async handleLocationData(bike, data) {
    const { latitude, longitude, address, timestamp } = data;

    // Update bike location
    bike.currentStatus.location = {
      type: 'Point',
      coordinates: [longitude, latitude],
      address,
      timestamp: timestamp ? new Date(timestamp) : new Date()
    };
    bike.currentStatus.lastSeen = new Date();

    await bike.save();

    // Cache live location
    await cache.setLiveLocation(bike._id, {
      coordinates: [longitude, latitude],
      address,
      timestamp: new Date()
    }, 60);

    // Check geofence violations
    if (bike.securitySettings.geofence.enabled) {
      const isInside = bike.isInGeofence();
      if (!isInside) {
        await this.createGeofenceAlert(bike, [longitude, latitude]);
      }
    }

    logger.debug(`Updated location for bike ${bike.vin}`);
  }

  async handleAlertData(bike, data) {
    const { alertType, severity, message, additionalData } = data;

    // Create alert based on vehicle-generated data
    await Alert.create({
      userId: bike.userId,
      bikeId: bike._id,
      type: alertType,
      severity: severity || 'medium',
      title: this.getAlertTitle(alertType),
      message: message || this.getAlertMessage(alertType),
      data: {
        location: bike.currentStatus.location.coordinates,
        ...additionalData
      },
      metadata: {
        source: 'vehicle',
        category: this.getAlertCategory(alertType)
      }
    });

    logger.info(`Created vehicle alert: ${alertType} for bike ${bike.vin}`);
  }

  async handleDiagnosticData(bike, data) {
    const { dtcCodes, healthScore } = data;

    // Update diagnostic information
    if (dtcCodes && dtcCodes.length > 0) {
      bike.diagnostics.dtcCodes = dtcCodes.map(dtc => ({
        code: dtc.code,
        description: dtc.description,
        severity: dtc.severity || 'medium',
        detectedAt: new Date(),
        resolved: false
      }));
    }

    if (healthScore !== undefined) {
      bike.diagnostics.healthScore = healthScore;
    }

    bike.diagnostics.lastDiagnosticRun = new Date();
    await bike.save();

    // Create maintenance alert if health score is low
    if (healthScore && healthScore < 70) {
      await Alert.create({
        userId: bike.userId,
        bikeId: bike._id,
        type: 'maintenance_due',
        severity: 'high',
        title: 'Vehicle Health Check Required',
        message: `Your bike's health score is ${healthScore}%. Please schedule a service check.`,
        metadata: {
          source: 'system',
          category: 'maintenance',
          requiresAction: true
        }
      });
    }

    logger.debug(`Updated diagnostics for bike ${bike.vin}`);
  }

  async handleOTAData(bike, data) {
    const { currentVersion, availableVersion, updateStatus } = data;

    bike.otaStatus = {
      ...bike.otaStatus,
      currentVersion: currentVersion || bike.otaStatus.currentVersion,
      availableVersion: availableVersion || bike.otaStatus.availableVersion,
      updateAvailable: availableVersion && availableVersion !== currentVersion,
      lastUpdateCheck: new Date()
    };

    if (updateStatus) {
      bike.otaStatus.updateHistory.push({
        version: availableVersion,
        installedAt: new Date(),
        status: updateStatus
      });
    }

    await bike.save();

    // Create OTA alert if update is available
    if (bike.otaStatus.updateAvailable) {
      await Alert.create({
        userId: bike.userId,
        bikeId: bike._id,
        type: 'ota_update_available',
        severity: 'medium',
        title: 'Software Update Available',
        message: `Version ${availableVersion} is available for your bike.`,
        metadata: {
          source: 'system',
          category: 'maintenance'
        }
      });
    }

    logger.debug(`Updated OTA status for bike ${bike.vin}`);
  }

  async handleEventData(bike, data) {
    const { eventType, severity, location, value, timestamp } = data;

    // Create harsh event alert
    await Alert.createHarshEventAlert(
      bike.userId,
      bike._id,
      eventType,
      location,
      severity,
      value
    );

    logger.info(`Processed driving event: ${eventType} for bike ${bike.vin}`);
  }

  async checkAlertConditions(bike, data) {
    // Check for low fuel
    if (data.fuelLevel && data.fuelLevel < 15) {
      await Alert.createFuelAlert(
        bike.userId,
        bike._id,
        data.fuelLevel,
        bike.currentStatus.location.coordinates
      );
    }

    // Check for low battery
    if (data.batteryLevel && data.batteryLevel < 20) {
      await Alert.create({
        userId: bike.userId,
        bikeId: bike._id,
        type: 'low_battery',
        severity: 'medium',
        title: 'Low Battery Alert',
        message: `Your bike's battery level is at ${data.batteryLevel}%.`,
        data: {
          batteryLevel: data.batteryLevel,
          location: bike.currentStatus.location.coordinates
        },
        metadata: {
          source: 'vehicle',
          category: 'maintenance'
        }
      });
    }

    // Check for engine overheating
    if (data.engineTemp && data.engineTemp > 110) {
      await Alert.create({
        userId: bike.userId,
        bikeId: bike._id,
        type: 'engine_overheat',
        severity: 'critical',
        title: 'Engine Overheating',
        message: `Engine temperature is ${data.engineTemp}°C. Stop riding immediately.`,
        data: {
          temperature: data.engineTemp,
          location: bike.currentStatus.location.coordinates
        },
        metadata: {
          source: 'vehicle',
          category: 'safety',
          requiresAction: true
        }
      });
    }
  }

  async createGeofenceAlert(bike, location) {
    const center = bike.securitySettings.geofence.center;
    const radius = bike.securitySettings.geofence.radius;
    
    // Calculate distance from center
    const distance = this.calculateDistance(center, location);
    const violation = distance - radius;

    await Alert.createGeofenceAlert(
      bike.userId,
      bike._id,
      location,
      Math.round(violation)
    );
  }

  calculateDistance(point1, point2) {
    const [lng1, lat1] = point1;
    const [lng2, lat2] = point2;
    
    const R = 6371000; // Earth's radius in meters
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng/2) * Math.sin(dLng/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }

  getAlertTitle(alertType) {
    const titles = {
      engine_malfunction: 'Engine Malfunction',
      theft_attempt: 'Theft Attempt Detected',
      accident_detected: 'Accident Detected',
      tire_pressure_low: 'Low Tire Pressure',
      connection_lost: 'Connection Lost'
    };
    return titles[alertType] || 'Vehicle Alert';
  }

  getAlertMessage(alertType) {
    const messages = {
      engine_malfunction: 'Your bike has detected an engine issue. Please check immediately.',
      theft_attempt: 'Unauthorized access to your bike has been detected.',
      accident_detected: 'An accident has been detected. Are you okay?',
      tire_pressure_low: 'Your tire pressure is below recommended levels.',
      connection_lost: 'Connection to your bike has been lost.'
    };
    return messages[alertType] || 'Please check your vehicle.';
  }

  getAlertCategory(alertType) {
    const categories = {
      engine_malfunction: 'safety',
      theft_attempt: 'security',
      accident_detected: 'safety',
      tire_pressure_low: 'maintenance',
      connection_lost: 'connectivity'
    };
    return categories[alertType] || 'safety';
  }

  publish(topic, message) {
    if (this.client && this.isConnected) {
      this.client.publish(topic, JSON.stringify(message));
      logger.debug(`Published MQTT message to ${topic}`);
    } else {
      logger.warn('MQTT client not connected, cannot publish message');
    }
  }

  disconnect() {
    if (this.client) {
      this.client.end();
      logger.info('MQTT Client disconnected');
    }
  }
}

module.exports = new MQTTService();