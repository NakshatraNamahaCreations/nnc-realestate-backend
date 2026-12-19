/**
 * Runs the API against a throwaway in-memory MongoDB and seeds it, so the whole
 * CRM can be tried without installing MongoDB or signing up for Atlas.
 *
 *   npm run dev:memory
 *
 * Data lives only as long as the process. For anything you want to keep, set
 * MONGO_URI in .env and use `npm run dev`.
 */
import dotenv from 'dotenv';
dotenv.config();

import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const PORT = process.env.PORT || 5000;

// A cold start on Windows (first run, or antivirus scanning the binary) can take
// well over the library's 10s default, so give it room before failing.
process.env.MONGOMS_LAUNCH_TIMEOUT = process.env.MONGOMS_LAUNCH_TIMEOUT || '120000';

const start = async () => {
  console.log('⏳ Starting in-memory MongoDB…');
  const mongo = await MongoMemoryServer.create();
  const uri = mongo.getUri();

  await mongoose.connect(uri);
  console.log('✅ In-memory MongoDB ready');

  // The seed script reads MONGO_URI, so point it at this instance
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = process.env.NODE_ENV || 'development';
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'dev_only_secret_change_in_production';

  console.log('🌱 Seeding demo data…');
  const { seedAll } = await import('./utils/seedData.js');
  await seedAll();

  const { default: app } = await import('./app.js');

  const server = app.listen(PORT, () => {
    console.log(`
🚀 API running on http://localhost:${PORT}  (in-memory database)

   Sign in with:
     admin@nnccrm.com    / admin123    (admin)
     priya@nnccrm.com    / agent123    (manager)
     karthik@nnccrm.com  / agent123    (agent)

   ⚠  Data is wiped when this process stops.
`);
  });

  const shutdown = async () => {
    console.log('\n👋 Shutting down…');
    server.close();
    await mongoose.connection.close();
    await mongo.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((err) => {
  console.error('❌ Failed to start:', err);
  process.exit(1);
});
