# Royal Enfield Companion API

A comprehensive backend API for the Royal Enfield Companion mobile application, providing real-time motorcycle data, trip tracking, service management, and user profile features.

## 🏗️ Architecture Overview

The backend is built with a modular architecture featuring three primary modules:

- **Home Module**: Bike status, alerts, quick actions, and OTA updates
- **Navigation Module**: Trip tracking, location services, and analytics
- **MyRE Module**: User profiles, diagnostics, service booking, and support

## 🚀 Features

### Core Functionality
- **Real-time bike monitoring** with connection status, fuel, battery, and location tracking
- **Trip management** with GPS tracking, harsh event detection, and analytics
- **Service booking system** with history tracking and feedback
- **Security features** including vacation mode, geofencing, and remote actions
- **User management** with profile customization and privacy controls

### Technical Features
- **JWT-based authentication** with refresh token support
- **Redis caching** for high-performance data retrieval
- **MongoDB** for scalable data storage
- **Rate limiting** and security middleware
- **Comprehensive logging** with Winston
- **Input validation** with Joi schemas
- **Real-time capabilities** ready for Socket.io/MQTT integration

## 📋 Prerequisites

- Node.js 18.x or higher
- MongoDB 6.0 or higher
- Redis 7.x or higher
- Docker and Docker Compose (for containerized deployment)

## 🛠️ Installation

### Local Development

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd re-companion-backend
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   ```bash
   cp .env.example .env
   # Edit .env file with your configuration
   ```

4. **Start MongoDB and Redis**
   ```bash
   # Using Docker Compose (recommended)
   docker-compose up mongodb redis -d
   
   # Or install locally and start services
   ```

5. **Run the application**
   ```bash
   # Development mode
   npm run dev
   
   # Production mode
   npm start
   ```

### Docker Deployment

1. **Using Docker Compose (Full Stack)**
   ```bash
   docker-compose up -d
   ```

2. **Build and run API only**
   ```bash
   docker build -t re-companion-api .
   docker run -p 3000:3000 --env-file .env re-companion-api
   ```

## 🔧 Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `NODE_ENV` | Environment mode | `development` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/re-companion` |
| `REDIS_URL` | Redis connection string | `redis://localhost:6379` |
| `JWT_SECRET` | JWT signing secret | Required |
| `JWT_REFRESH_SECRET` | JWT refresh token secret | Required |
| `JWT_EXPIRES_IN` | JWT expiration time | `7d` |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | `900000` (15 min) |
| `RATE_LIMIT_MAX_REQUESTS` | Max requests per window | `100` |
| `LOG_LEVEL` | Logging level | `info` |
| `ALLOWED_ORIGINS` | CORS allowed origins | `http://localhost:3000` |

## 📚 API Documentation

### Base URL
```
http://localhost:3000/api
```

### Authentication
Most endpoints require JWT authentication. Include the token in the Authorization header:
```
Authorization: Bearer <your-jwt-token>
```

### API Modules

#### Home Module (`/api/home`)
- `GET /bike-status/:userId` - Get bike connection status and basic info
- `POST /quick-action` - Execute quick actions (lock, horn, lights, etc.)
- `GET /alerts/:userId` - Get user alerts with pagination
- `PATCH /alerts/:alertId/read` - Mark alert as read
- `GET /ota-status/:bikeId` - Check OTA update status
- `GET /summary` - Get home dashboard summary

#### Navigation Module (`/api/navigation`)
- `GET /trips/:userId` - Get user trip history
- `GET /trip/:tripId` - Get detailed trip information
- `POST /trip/start` - Start a new trip
- `POST /trip/:tripId/end` - End an ongoing trip
- `POST /trip/:tripId/trace` - Add location point to trip trace
- `POST /live-share/:tripId` - Start live trip sharing
- `POST /geo-fence` - Set geofence for bike
- `GET /bike-location/:bikeId` - Get current bike location
- `GET /trip-analytics/:userId` - Get trip analytics and statistics

#### MyRE Module (`/api/myre`)
- `GET /profile/:userId` - Get user profile and bike ownership info
- `PUT /profile/update-pin` - Update user's digital PIN
- `PUT /profile/update` - Update user profile information
- `GET /health/:bikeId` - Get bike health status (TPMS, battery, fuel)
- `GET /diagnostics/:bikeId` - Get bike diagnostics and DTC codes
- `POST /service/book` - Book a service appointment
- `GET /service/history/:bikeId` - Get service history for bike
- `POST /service/:serviceId/feedback` - Submit service feedback
- `POST /security/mode` - Update bike security mode
- `PUT /privacy/settings` - Update privacy settings
- `GET /support/faq` - Get frequently asked questions
- `POST /support/chat` - Submit a support message

### System Endpoints
- `GET /health` - Health check endpoint
- `GET /metrics` - System metrics (authenticated)
- `GET /api/docs` - API documentation

## 🗄️ Database Schema

### Collections

#### Users
```javascript
{
  name: String,
  phone: String (unique),
  email: String (unique),
  bikes: [ObjectId],
  pinHash: String,
  preferences: Object,
  authTokens: Array,
  role: String,
  emergencyContacts: Array
}
```

#### Bikes
```javascript
{
  userId: ObjectId,
  vin: String (unique),
  model: Object,
  currentStatus: {
    ignition: String,
    fuelLevel: Number,
    batteryLevel: Number,
    location: Object,
    alerts: Array,
    security: Object,
    diagnostics: Object,
    tpms: Object
  },
  geofence: Object,
  otaStatus: Object
}
```

#### Trips
```javascript
{
  bikeId: ObjectId,
  userId: ObjectId,
  startTime: Date,
  endTime: Date,
  startLocation: Object,
  endLocation: Object,
  distance: Number,
  duration: Number,
  mapTrace: Array,
  harshEvents: Array,
  analytics: Object
}
```

#### Services
```javascript
{
  bookingId: String (unique),
  bikeId: ObjectId,
  userId: ObjectId,
  serviceCenter: Object,
  serviceType: String,
  scheduledDate: Date,
  status: String,
  services: Array,
  totalCost: Object,
  feedback: Object
}
```

## 🧪 Testing

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage
```

## 📊 Monitoring

### Health Check
```bash
curl http://localhost:3000/health
```

### Logs
Logs are written to:
- Console (development)
- `logs/combined.log` (all logs)
- `logs/error.log` (errors only)

### Metrics
Access system metrics at `/metrics` (requires authentication)

## 🔒 Security Features

- **Helmet.js** for security headers
- **CORS** protection with configurable origins
- **Rate limiting** to prevent abuse
- **Input validation** with Joi schemas
- **JWT authentication** with refresh tokens
- **Audit logging** for sensitive operations
- **Role-based access control**
- **Request ID tracking**

## 🚀 Deployment

### Production Checklist

1. **Environment Setup**
   - Set strong JWT secrets
   - Configure production database URLs
   - Set appropriate CORS origins
   - Configure rate limiting
   - Set up SSL/TLS certificates

2. **Database Setup**
   - Create production MongoDB instance
   - Set up Redis cluster for caching
   - Configure database backups
   - Set up monitoring

3. **Infrastructure**
   - Deploy with Docker or container orchestration
   - Set up load balancer
   - Configure health checks
   - Set up logging aggregation
   - Configure monitoring and alerting

### Docker Production Deployment

```bash
# Build production image
docker build -t re-companion-api:latest .

# Run with production environment
docker run -d \
  --name re-companion-api \
  -p 3000:3000 \
  --env-file .env.production \
  --restart unless-stopped \
  re-companion-api:latest
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Guidelines

- Follow the existing code style
- Add tests for new features
- Update documentation
- Ensure all tests pass
- Follow semantic versioning

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

For support and questions:
- Email: api-support@royalenfield.com
- Documentation: Visit `/api/docs` endpoint
- Issues: Create an issue in the repository

## 🗺️ Roadmap

- [ ] Real-time WebSocket implementation
- [ ] MQTT integration for vehicle communication
- [ ] Advanced analytics and ML features
- [ ] Multi-language support
- [ ] Advanced security features (2FA, device fingerprinting)
- [ ] Performance optimizations
- [ ] GraphQL API support
- [ ] Microservices architecture migration

---

**Made with ❤️ for Royal Enfield riders**