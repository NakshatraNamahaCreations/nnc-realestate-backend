/**
 * CLI seeder — wipes the CRM collections and loads the demo dataset.
 *   npm run seed            -> wipe, then seed
 *   npm run seed -- --keep  -> seed without wiping
 */
import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { seedAll } from './seedData.js';

const run = async () => {
  await connectDB();

  const { users, properties, leads } = await seedAll({
    keep: process.argv.includes('--keep'),
  });

  console.log(`
✅ Seed complete!

   Users:       ${users.length}
   Properties:  ${properties.length}
   Leads:       ${leads.length}  (2 left unassigned on purpose)

   Login with:
     admin@nnccrm.com    / admin123   (admin)
     priya@nnccrm.com    / agent123   (manager)
     karthik@nnccrm.com  / agent123   (agent)
`);

  await mongoose.connection.close();
  process.exit(0);
};

run().catch(async (err) => {
  console.error('❌ Seed failed:', err);
  await mongoose.connection.close();
  process.exit(1);
});
