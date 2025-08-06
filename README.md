# RE Companion Backend API

A scalable, modular backend API for the Royal Enfield Companion App, built with Node.js, Express, MongoDB, and real-time capabilities.

## 🏗️ Architecture Overview

The backend is structured into three main modules:

### 🏠 **Home Module** (`/api/home`)
- **Bike Status**: Real-time vehicle telemetry (fuel, battery, location, connection)
- **Quick Actions**: Vacation mode, live location sharing, emergency controls
- **Alerts**: Low fuel, harsh braking, geofence violations, maintenance reminders
- **OTA Updates**: Firmware update status and management

### 🧭 **Navigation Module** (`/api/navigation`)
- **Trip Management**: Start, track, and analyze rides
- **Live Tracking**: Real-time location sharing with contacts
- **Geofencing**: Set boundaries with violation alerts
- **Route Analytics**: Driving scores, harsh event detection, fuel efficiency

### 🔧 **My RE Module** (`/api/myre`)
- **Profile Management**: User settings, bike ownership, preferences
- **Health Monitoring**: TPMS, battery, diagnostics (DTCs)
- **Service Management**: Book appointments, track history, reminders
- **Security**: Digital PIN, vacation mode, privacy controls

## 🚀 Quick Start

### Prerequisites
- Node.js 18+ 
- MongoDB 6.0+
- Redis 7+ (optional, for caching)
- Docker & Docker Compose (recommended)

### 1. Clone & Install

```bash
git clone <repository-url>
cd re-companion-backend
npm install
```

### 2. Environment Setup

```bash
cp .env.example .env
# Edit .env with your configuration
```

### 3. Start with Docker (Recommended)

```bash
# Development
docker-compose up -d

# Production
NODE_ENV=production docker-compose --profile production up -d

# With monitoring
docker-compose --profile monitoring up -d
```

### 4. Manual Setup (Alternative)

```bash
# Start MongoDB and Redis locally
# Then start the API
npm run dev
```

## 📊 API Documentation

Once running, visit:
- **API Docs**: http://localhost:3000/api-docs
- **Health Check**: http://localhost:3000/health

## 🔐 Authentication & Security

### JWT Authentication
```javascript
// Login example
POST /api/auth/login
{
  "email": "rider@example.com",
  "pin": "1234"
}

// Include token in requests
Authorization: Bearer <jwt-token>
```

### Security Features
- **Rate Limiting**: Global and endpoint-specific limits
- **Input Validation**: Joi/express-validator with sanitization
- **Security Headers**: Helmet.js with CSP
- **Audit Logging**: All security events tracked
- **Role-Based Access**: Rider, Service Center, Admin roles

## 📡 Real-Time Features

### Socket.IO Events
```javascript
// Vehicle status updates
socket.on('vehicle:status', (data) => {
  console.log('Real-time vehicle data:', data);
});

// Alert notifications
socket.on('alert:new', (alert) => {
  console.log('New alert:', alert);
});
```

### MQTT Integration
Vehicle telemetry ingested via MQTT:
```
Topic: vehicles/{vin}/telemetry
Payload: {
  "ignition": true,
  "fuelLevel": 85,
  "location": [77.123, 28.456],
  "speed": 45
}
```

## 🗄️ Database Schema

### Core Models

**User**
- Authentication (email, PIN hash)
- Bike ownership references
- Preferences & privacy settings
- Role-based permissions

**Bike**
- Vehicle information (VIN, model, year)
- Real-time status (fuel, battery, location)
- Security settings (geofence, vacation mode)
- Service & diagnostic data

**Trip**
- Journey tracking with route data
- Driving scores & harsh events
- Live sharing capabilities
- Geofence monitoring

**Alert**
- Categorized notifications
- Severity levels & auto-resolution
- User acknowledgment tracking

**Service**
- Appointment booking & management
- Work orders & invoicing
- Feedback & ratings

## 🔧 Configuration

### Environment Variables

```bash
# Server
NODE_ENV=development
PORT=3000
HOST=localhost

# Database
MONGODB_URI=mongodb://localhost:27017/re_companion
REDIS_HOST=localhost
REDIS_PORT=6379

# Security
JWT_SECRET=your_super_secret_key
JWT_EXPIRES_IN=7d
BCRYPT_SALT_ROUNDS=12

# External Services
MQTT_BROKER_URL=mqtt://localhost:1883
MAPS_API_KEY=your_maps_api_key
SMS_SERVICE_API_KEY=your_sms_service_key

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
```

## 📈 Performance & Scalability

### Caching Strategy
- **Redis**: Vehicle status, alerts, user sessions
- **TTL-based**: Automatic expiration for real-time data
- **Cache invalidation**: Smart clearing on data updates

### Database Optimization
- **Indexes**: Geospatial, compound, and text indexes
- **Aggregation**: Efficient trip statistics and analytics
- **Connection pooling**: Optimized MongoDB connections

### Monitoring
```bash
# Health metrics
GET /health

# Prometheus metrics (with monitoring profile)
GET /metrics
```

## 🧪 Testing

```bash
# Unit tests
npm test

# Integration tests
npm run test:integration

# Coverage report
npm run test:coverage

# Load testing
npm run test:load
```

## 🚢 Deployment

### Docker Production
```bash
# Build production image
docker build --target production -t re-companion-api .

# Deploy with compose
NODE_ENV=production docker-compose --profile production up -d
```

### Kubernetes
```bash
# Apply configurations
kubectl apply -f k8s/

# Check deployment
kubectl get pods -l app=re-companion-api
```

### CI/CD Pipeline
GitHub Actions workflow included for:
- Automated testing
- Security scanning
- Docker image building
- Deployment to staging/production

## 🔍 Monitoring & Logging

### Structured Logging
- **Winston**: JSON-formatted logs
- **Audit trail**: Security events tracked
- **Log rotation**: Automatic file management
- **Different levels**: Error, warn, info, debug

### Health Checks
- **Application**: `/health` endpoint
- **Database**: Connection monitoring
- **External services**: MQTT, Redis status
- **Docker**: Built-in healthchecks

### Metrics (Optional)
- **Prometheus**: Application metrics
- **Grafana**: Visualization dashboards
- **Alerts**: Critical issue notifications

## 🛡️ Security Best Practices

### Implementation
- **HTTPS Only**: TLS 1.3 in production
- **Input Validation**: All endpoints protected
- **SQL Injection**: MongoDB sanitization
- **XSS Protection**: Content Security Policy
- **Rate Limiting**: DDoS protection
- **Audit Logging**: Security event tracking

### Compliance
- **Data Privacy**: GDPR-ready user data handling
- **Automotive Security**: ISO/SAE 21434 considerations
- **API Security**: OWASP API Security Top 10

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

### Development Guidelines
- **Code Style**: ESLint + Prettier
- **Testing**: Minimum 80% coverage
- **Documentation**: JSDoc for all functions
- **Security**: Security review for all PRs

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

- **Documentation**: [API Docs](http://localhost:3000/api-docs)
- **Issues**: [GitHub Issues](https://github.com/your-org/re-companion-backend/issues)
- **Email**: support@re-companion.com

## 🔮 Roadmap

### Phase 1 (Current)
- ✅ Core API modules (Home, Navigation, My RE)
- ✅ Real-time vehicle tracking
- ✅ Security & authentication
- ✅ Docker deployment

### Phase 2 (Next)
- [ ] GraphQL API support
- [ ] Advanced analytics & ML insights
- [ ] Multi-tenant architecture
- [ ] Mobile push notifications

### Phase 3 (Future)
- [ ] Microservices architecture
- [ ] Event-driven architecture
- [ ] Advanced IoT integrations
- [ ] Blockchain-based vehicle identity

---

**Built with ❤️ for Royal Enfield riders worldwide**