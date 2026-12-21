import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import propertyRoutes from './routes/propertyRoutes.js';
import leadRoutes from './routes/leadRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import dailyUpdateRoutes from './routes/dailyUpdateRoutes.js';
import dealRoutes from './routes/dealRoutes.js';
import assignmentRoutes from './routes/assignmentRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import prospectRoutes from './routes/prospectRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import unitRoutes from './routes/unitRoutes.js';
import siteVisitRoutes from './routes/siteVisitRoutes.js';
import messageRoutes from './routes/messageRoutes.js';

import { notFound, errorHandler } from './middleware/errorHandler.js';

const app = express();

app.use(helmet());
// CLIENT_URL may list several origins, comma separated. Requests with no
// Origin header — the mobile app, curl, server-to-server — are not browser
// cross-origin requests at all, so they are not the thing CORS guards.
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/[/]+$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: (origin, done) => {
    if (!origin || allowedOrigins.includes(origin.replace(/[/]+$/, ''))) return done(null, true);
    return done(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV === 'development') app.use(morgan('dev'));

// Slow down brute-force attempts on the auth endpoints
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, message: 'Too many login attempts — please try again in 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false,
}));

app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/activities', activityRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/daily-updates', dailyUpdateRoutes);
app.use('/api/deals', dealRoutes);
app.use('/api/assignment', assignmentRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/prospects', prospectRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/units', unitRoutes);
app.use('/api/site-visits', siteVisitRoutes);
app.use('/api/messages', messageRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
