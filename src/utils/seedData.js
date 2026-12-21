/**
 * The demo dataset. Exported as seedAll() so both the CLI seeder and the
 * in-memory dev server can use it. Assumes mongoose is already connected.
 */
import User from '../models/User.js';
import Property from '../models/Property.js';
import Lead from '../models/Lead.js';
import Activity from '../models/Activity.js';
import Task from '../models/Task.js';
import DailyUpdate from '../models/DailyUpdate.js';
import Deal from '../models/Deal.js';
import AssignmentRule from '../models/AssignmentRule.js';
import Contact from '../models/Contact.js';
import Prospect from '../models/Prospect.js';
import Project from '../models/Project.js';
import Unit from '../models/Unit.js';
import SiteVisit from '../models/SiteVisit.js';
import Message from '../models/Message.js';
import MessageTemplate from '../models/MessageTemplate.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
const daysAhead = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);
const todayAt = (h) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };

const LOCALITIES = [
  'Adyar', 'Anna Nagar', 'Velachery', 'OMR Thoraipakkam', 'Porur', 'Tambaram',
  'Guindy', 'T Nagar', 'Perungudi', 'Sholinganallur', 'Medavakkam', 'Nungambakkam',
];

const seedUsers = async () => {
  const defs = [
    { name: 'Admin', email: 'admin@nnccrm.com', password: 'admin123', phone: '9840000001', role: 'admin' },
    { name: 'Priya Raman', email: 'priya@nnccrm.com', password: 'agent123', phone: '9840000002', role: 'manager' },
    { name: 'Karthik Subramani', email: 'karthik@nnccrm.com', password: 'agent123', phone: '9840000003', role: 'agent' },
    { name: 'Divya Lakshmi', email: 'divya@nnccrm.com', password: 'agent123', phone: '9840000004', role: 'agent' },
    { name: 'Arun Prakash', email: 'arun@nnccrm.com', password: 'agent123', phone: '9840000005', role: 'agent' },
  ];

  const users = [];
  for (const def of defs) {
    let user = await User.findOne({ email: def.email });
    if (!user) user = await User.create(def);
    users.push(user);
  }
  return users;
};

const seedProperties = async (users) => {
  const [admin, manager, ...agents] = users;

  const defs = [
    {
      title: '3 BHK Sea-facing Apartment in Adyar',
      propertyType: 'apartment', listingType: 'sale', price: 14500000, area: 1620,
      bedrooms: 3, bathrooms: 3, balconies: 2, floor: 7, totalFloors: 12,
      facing: 'east', furnishing: 'semi_furnished', ageOfProperty: 3,
      address: { line1: '12, Besant Avenue', locality: 'Adyar', city: 'Chennai', state: 'Tamil Nadu', pincode: '600020', landmark: 'Near Adyar Depot' },
      amenities: ['Lift', 'Covered Parking', 'Power Backup', 'Gym', 'Security', 'Clubhouse'],
      owner: { name: 'Ramesh Iyer', phone: '9790011223', email: 'ramesh.iyer@example.com' },
      isFeatured: true,
    },
    {
      title: '2 BHK Ready-to-move Flat, Velachery',
      propertyType: 'apartment', listingType: 'sale', price: 7800000, area: 1050,
      bedrooms: 2, bathrooms: 2, balconies: 1, floor: 3, totalFloors: 5,
      facing: 'north', furnishing: 'unfurnished', ageOfProperty: 6,
      address: { line1: '45, Vijayanagar', locality: 'Velachery', city: 'Chennai', state: 'Tamil Nadu', pincode: '600042', landmark: 'Near Phoenix Mall' },
      amenities: ['Lift', 'Two Wheeler Parking', 'Borewell', 'Security'],
      owner: { name: 'Lakshmi Narayanan', phone: '9790011224' },
    },
    {
      title: 'Luxury 4 BHK Villa, ECR',
      propertyType: 'villa', listingType: 'sale', price: 32500000, area: 3400,
      bedrooms: 4, bathrooms: 5, balconies: 3, totalFloors: 2,
      facing: 'south_east', furnishing: 'fully_furnished', ageOfProperty: 1,
      address: { line1: 'Plot 8, Palm Grove', locality: 'Sholinganallur', city: 'Chennai', state: 'Tamil Nadu', pincode: '600119', landmark: 'Off ECR' },
      amenities: ['Private Pool', 'Garden', 'Car Parking', 'Modular Kitchen', 'Solar Water Heater'],
      owner: { name: 'Vikram Chandra', phone: '9790011225' },
      isFeatured: true,
    },
    {
      title: 'DTCP Approved Residential Plot, Tambaram',
      propertyType: 'plot', listingType: 'sale', price: 4200000, area: 2400, areaUnit: 'sqft',
      bedrooms: 0, bathrooms: 0, facing: 'west',
      address: { line1: 'Survey No 221/3', locality: 'Tambaram', city: 'Chennai', state: 'Tamil Nadu', pincode: '600045', landmark: 'Near Railway Station' },
      amenities: ['Compound Wall', 'Road Access', 'Water Connection'],
      owner: { name: 'Senthil Kumar', phone: '9790011226' },
    },
    {
      title: '2 BHK Semi-furnished Flat for Rent, OMR',
      propertyType: 'apartment', listingType: 'rent', price: 28000, area: 1150,
      bedrooms: 2, bathrooms: 2, balconies: 1, floor: 5, totalFloors: 9,
      facing: 'east', furnishing: 'semi_furnished', ageOfProperty: 4,
      maintenanceCharge: 3000,
      address: { line1: 'Casa Grande Towers', locality: 'OMR Thoraipakkam', city: 'Chennai', state: 'Tamil Nadu', pincode: '600097' },
      amenities: ['Lift', 'Gym', 'Covered Parking', 'Power Backup', 'Swimming Pool'],
      owner: { name: 'Anitha Gopal', phone: '9790011227' },
    },
    {
      title: 'Commercial Office Space, Guindy',
      propertyType: 'office', listingType: 'rent', price: 185000, area: 2800,
      bedrooms: 0, bathrooms: 3, floor: 4, totalFloors: 8,
      furnishing: 'fully_furnished', ageOfProperty: 5, maintenanceCharge: 15000,
      address: { line1: 'Olympia Tech Park', locality: 'Guindy', city: 'Chennai', state: 'Tamil Nadu', pincode: '600032' },
      amenities: ['Lift', 'Central AC', 'Power Backup', 'Cafeteria', '24x7 Security', 'Server Room'],
      owner: { name: 'Olympia Group', phone: '9790011228' },
    },
    {
      title: '3 BHK Independent House, Anna Nagar',
      propertyType: 'independent_house', listingType: 'sale', price: 19500000, area: 2100,
      bedrooms: 3, bathrooms: 3, totalFloors: 2, facing: 'north_east',
      furnishing: 'semi_furnished', ageOfProperty: 12,
      address: { line1: 'AH Block, 2nd Street', locality: 'Anna Nagar', city: 'Chennai', state: 'Tamil Nadu', pincode: '600040', landmark: 'Near Tower Park' },
      amenities: ['Car Parking', 'Borewell', 'Compound Wall', 'Terrace'],
      owner: { name: 'Jayanthi Krishnan', phone: '9790011229' },
    },
    {
      title: '1 BHK Budget Flat, Porur',
      propertyType: 'apartment', listingType: 'rent', price: 12500, area: 620,
      bedrooms: 1, bathrooms: 1, floor: 2, totalFloors: 4,
      furnishing: 'unfurnished', ageOfProperty: 8,
      address: { line1: 'Mount Poonamallee Road', locality: 'Porur', city: 'Chennai', state: 'Tamil Nadu', pincode: '600116' },
      amenities: ['Two Wheeler Parking', 'Borewell'],
      owner: { name: 'Mohan Das', phone: '9790011230' },
    },
  ];

  // Owners, status and follow-up dates are laid out on purpose rather than at
  // random, so every Properties view has something in it to look at:
  // 2 due today, 2 in backlog, 4 booked ahead, 5 still available.
  const team = [admin, manager, ...agents];
  const extras = [
    { status: 'available',  nextFollowUp: todayAt(11),    followUpNote: 'Owner wants a price review' },
    { status: 'available',  nextFollowUp: todayAt(16),    followUpNote: 'Send the latest photos' },
    { status: 'under_offer', nextFollowUp: daysAhead(2),  followUpNote: 'Buyer deciding after the second visit' },
    { status: 'available',  nextFollowUp: daysAgo(3),     followUpNote: 'Owner never answered — try again' },
    { status: 'available',  nextFollowUp: daysAgo(1),     followUpNote: 'Confirm whether the rent is negotiable' },
    { status: 'available',  nextFollowUp: daysAhead(5),   followUpNote: 'Quarterly check with the facility team' },
    { status: 'sold',       nextFollowUp: null },
    { status: 'rented',     nextFollowUp: null },
  ];

  const created = [];
  for (const [i, def] of defs.entries()) {
    const extra = extras[i] || {};
    const holder = team[i % team.length];
    const property = await Property.create({
      ...def,
      ...extra,
      lastFollowUpAt: extra.nextFollowUp ? daysAgo(7) : undefined,
      createdBy: admin._id,
      assignedTo: holder._id,
      assignedAt: daysAgo(14),
      assignmentHistory: [
        { agent: holder._id, assignedBy: admin._id, assignedAt: daysAgo(14), reason: 'Listing created' },
      ],
    });
    created.push(property);
  }
  return created;
};

const seedLeads = async (users, properties) => {
  const [admin, manager, ...agents] = users;

  const defs = [
    {
      name: 'Suresh Babu', phone: '9876543210', email: 'suresh.babu@example.com',
      occupation: 'Software Engineer', company: 'Zoho',
      source: 'website', sourceDetail: 'Homepage enquiry form',
      status: 'qualified', priority: 'hot',
      requirement: {
        purpose: 'end_use', propertyType: 'apartment', listingType: 'sale', bedrooms: 3,
        budgetMin: 12000000, budgetMax: 16000000, areaMin: 1400,
        preferredLocalities: ['Adyar', 'Besant Nagar'], city: 'Chennai',
        possessionTimeline: 'within_3_months', fundingMode: 'home_loan', loanApproved: true,
        notes: 'Wife works in Adyar, wants school nearby',
      },
      contactPersons: [
        { name: 'Meena Suresh', phone: '9876543211', relation: 'spouse', isPrimary: false, notes: 'Decision maker on location' },
      ],
      nextFollowUp: daysAhead(1),
    },
    {
      name: 'Anand Krishnan', phone: '9876543212', email: 'anand.k@example.com',
      occupation: 'Business Owner',
      source: 'referral', referredBy: 'Ramesh Iyer (existing client)',
      status: 'site_visit', priority: 'hot',
      requirement: {
        purpose: 'investment', propertyType: 'villa', listingType: 'sale', bedrooms: 4,
        budgetMin: 28000000, budgetMax: 35000000,
        preferredLocalities: ['Sholinganallur', 'ECR'], city: 'Chennai',
        possessionTimeline: 'immediate', fundingMode: 'self_funded',
      },
      nextFollowUp: new Date(),
    },
    {
      name: 'Fathima Begum', phone: '9876543213', email: 'fathima.b@example.com',
      occupation: 'Doctor',
      source: 'portal_99acres', sourceDetail: 'Lead ID 99A-28471',
      status: 'contacted', priority: 'warm',
      requirement: {
        purpose: 'end_use', propertyType: 'apartment', listingType: 'rent', bedrooms: 2,
        budgetMin: 20000, budgetMax: 32000,
        preferredLocalities: ['OMR Thoraipakkam', 'Perungudi'], city: 'Chennai',
        possessionTimeline: 'immediate',
      },
      nextFollowUp: daysAhead(2),
    },
    {
      name: 'Rajesh Menon', phone: '9876543214',
      occupation: 'Bank Manager',
      source: 'walk_in', status: 'new', priority: 'warm',
      requirement: {
        purpose: 'end_use', propertyType: 'apartment', listingType: 'sale', bedrooms: 2,
        budgetMin: 6500000, budgetMax: 8500000,
        preferredLocalities: ['Velachery', 'Medavakkam'], city: 'Chennai',
        possessionTimeline: 'within_6_months', fundingMode: 'home_loan',
      },
    },
    {
      name: 'Deepa Shankar', phone: '9876543215', email: 'deepa.s@example.com',
      source: 'social_media', sourceDetail: 'Instagram ad - Villa campaign',
      status: 'negotiation', priority: 'hot',
      requirement: {
        purpose: 'end_use', propertyType: 'independent_house', listingType: 'sale', bedrooms: 3,
        budgetMin: 17000000, budgetMax: 21000000,
        preferredLocalities: ['Anna Nagar'], city: 'Chennai',
        possessionTimeline: 'within_3_months', fundingMode: 'partial_loan', loanApproved: true,
      },
      contactPersons: [
        { name: 'Shankar Narayan', phone: '9876543216', relation: 'spouse', isPrimary: true },
        { name: 'CA Vignesh', phone: '9876543217', relation: 'other', notes: 'Handles the paperwork' },
      ],
      nextFollowUp: daysAhead(1),
    },
    {
      name: 'Vignesh Kumar', phone: '9876543218',
      occupation: 'IT Consultant',
      source: 'google_ads', status: 'new', priority: 'cold',
      requirement: {
        purpose: 'investment', propertyType: 'plot', listingType: 'sale',
        budgetMin: 3500000, budgetMax: 5000000,
        preferredLocalities: ['Tambaram', 'Guduvanchery'], city: 'Chennai',
        possessionTimeline: 'flexible', fundingMode: 'self_funded',
      },
    },
    {
      name: 'Priyanka Reddy', phone: '9876543219', email: 'priyanka.r@example.com',
      occupation: 'HR Manager', company: 'TCS',
      source: 'portal_magicbricks', status: 'contacted', priority: 'warm',
      requirement: {
        purpose: 'end_use', propertyType: 'apartment', listingType: 'rent', bedrooms: 1,
        budgetMin: 10000, budgetMax: 15000,
        preferredLocalities: ['Porur'], city: 'Chennai',
        possessionTimeline: 'immediate',
      },
      nextFollowUp: daysAgo(2),   // deliberately overdue
    },
    {
      name: 'Mohammed Rafi', phone: '9876543220',
      source: 'cold_call', status: 'lost', priority: 'cold',
      lostReason: 'budget_mismatch', lostNote: 'Wanted 3 BHK in Adyar under 90L',
      requirement: {
        propertyType: 'apartment', listingType: 'sale', bedrooms: 3,
        budgetMin: 7000000, budgetMax: 9000000,
        preferredLocalities: ['Adyar'], city: 'Chennai',
      },
    },
    {
      name: 'Geetha Raghavan', phone: '9876543221', email: 'geetha.r@example.com',
      occupation: 'Professor',
      source: 'referral', referredBy: 'Jayanthi Krishnan',
      status: 'won', priority: 'hot',
      requirement: {
        purpose: 'end_use', propertyType: 'apartment', listingType: 'sale', bedrooms: 2,
        budgetMin: 7000000, budgetMax: 8500000,
        preferredLocalities: ['Velachery'], city: 'Chennai',
        fundingMode: 'self_funded',
      },
    },
    {
      name: 'Hari Prasad', phone: '9876543222',
      occupation: 'Startup Founder',
      source: 'exhibition', sourceDetail: 'Chennai Property Expo 2025',
      status: 'qualified', priority: 'warm',
      requirement: {
        purpose: 'rental_income', propertyType: 'office', listingType: 'rent',
        budgetMin: 150000, budgetMax: 200000, areaMin: 2500,
        preferredLocalities: ['Guindy', 'Nungambakkam'], city: 'Chennai',
        possessionTimeline: 'within_3_months',
      },
      nextFollowUp: new Date(),
    },
    // A few unassigned leads so the auto-assign button has something to do
    {
      name: 'Sangeetha Mohan', phone: '9876543223', source: 'website',
      status: 'new', priority: 'warm',
      requirement: {
        propertyType: 'apartment', listingType: 'sale', bedrooms: 3,
        budgetMin: 9000000, budgetMax: 13000000,
        preferredLocalities: ['Porur', 'Velachery'], city: 'Chennai',
      },
      _unassigned: true,
    },
    {
      name: 'Balaji Venkat', phone: '9876543224', source: 'portal_housing',
      status: 'new', priority: 'cold',
      requirement: {
        propertyType: 'plot', listingType: 'sale',
        budgetMin: 2500000, budgetMax: 4500000,
        preferredLocalities: ['Tambaram'], city: 'Chennai',
      },
      _unassigned: true,
    },
  ];

  const created = [];
  for (const [i, def] of defs.entries()) {
    const { _unassigned, ...fields } = def;
    const agent = agents[i % agents.length];

    const lead = new Lead({
      ...fields,
      createdBy: admin._id,
      interestedProperties: Math.random() > 0.5 ? [pick(properties)._id] : [],
      createdAt: daysAgo(Math.floor(Math.random() * 45)),
    });

    if (!_unassigned) {
      lead.assignedTo = agent._id;
      lead.assignedAt = daysAgo(Math.floor(Math.random() * 20));
      lead.assignmentMode = i % 3 === 0 ? 'manual' : 'auto';
      lead.assignmentHistory = [{
        agent: agent._id,
        assignedBy: manager._id,
        assignedAt: lead.assignedAt,
        mode: lead.assignmentMode,
        reason: lead.assignmentMode === 'auto' ? 'Auto (round_robin)' : 'Assigned by manager',
      }];
    }

    await lead.save();
    created.push(lead);
  }
  return created;
};

const seedActivitiesAndTasks = async (users, leads, properties) => {
  const [admin, manager, ...agents] = users;
  const activeLeads = leads.filter((l) => !['won', 'lost'].includes(l.status) && l.assignedTo);

  // Follow-up history
  for (const lead of activeLeads) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const type = pick(['call', 'whatsapp', 'meeting', 'site_visit']);
      await Activity.create({
        type,
        subject: {
          call: 'Introduction call',
          whatsapp: 'Shared property options on WhatsApp',
          meeting: 'Office meeting — requirement discussion',
          site_visit: 'Site visit scheduled',
        }[type],
        notes: pick([
          'Budget confirmed, looking for east-facing units.',
          'Asked for floor plans and price break-up.',
          'Will decide after discussing with family.',
          'Interested, wants a second visit this weekend.',
        ]),
        lead: lead._id,
        property: Math.random() > 0.5 ? pick(properties)._id : undefined,
        status: 'completed',
        completedAt: daysAgo(Math.floor(Math.random() * 10)),
        outcome: pick(['interested', 'callback_later', 'visit_done']),
        assignedTo: lead.assignedTo,
        createdBy: lead.assignedTo,
      });
    }
  }

  // Tasks across today / overdue / upcoming
  const taskDefs = [
    { title: 'Call Suresh Babu — share Adyar floor plans', category: 'follow_up', priority: 'high', dueDate: new Date(), leadIdx: 0 },
    { title: 'Arrange site visit for Anand Krishnan (ECR villa)', category: 'site_visit', priority: 'high', dueDate: daysAhead(1), leadIdx: 1 },
    { title: 'Collect ID proof & salary slips from Fathima', category: 'documentation', priority: 'medium', dueDate: daysAhead(3), leadIdx: 2 },
    { title: 'Follow up on Priyanka Reddy — not reachable', category: 'follow_up', priority: 'medium', dueDate: daysAgo(2), leadIdx: 6 },
    { title: 'Send rental agreement draft to Deepa Shankar', category: 'documentation', priority: 'high', dueDate: new Date(), leadIdx: 4 },
    { title: 'Update Velachery flat photos in listing', category: 'listing_update', priority: 'low', dueDate: daysAhead(5) },
    { title: 'Meet owner of Anna Nagar house — price revision', category: 'owner_meeting', priority: 'medium', dueDate: daysAhead(2) },
    { title: 'Collect token advance from Geetha Raghavan', category: 'payment_collection', priority: 'high', dueDate: daysAgo(1), leadIdx: 8 },
  ];

  for (const [i, def] of taskDefs.entries()) {
    const { leadIdx, ...rest } = def;
    const lead = leadIdx !== undefined ? leads[leadIdx] : null;
    const assignee = lead?.assignedTo || agents[i % agents.length]._id;

    await Task.create({
      ...rest,
      lead: lead?._id,
      property: leadIdx === undefined ? pick(properties)._id : undefined,
      status: i === 5 ? 'in_progress' : 'open',
      assignedTo: assignee,
      assignedBy: manager._id,
      createdBy: manager._id,
    });
  }

  // A couple of completed tasks for history
  await Task.create({
    title: 'Verify EC and patta for Tambaram plot',
    category: 'documentation', priority: 'medium',
    dueDate: daysAgo(4), status: 'completed', completedAt: daysAgo(3),
    completionNote: 'EC clear for 13 years, patta in owner name.',
    property: properties[3]._id,
    assignedTo: agents[0]._id, assignedBy: manager._id, createdBy: manager._id,
  });
};

const seedDailyUpdates = async (users, leads) => {
  const activeLeads = leads.filter((l) => !['won', 'lost'].includes(l.status) && l.assignedTo);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Yesterday: everyone reported. Today: only some, so the pending list is real.
  for (const [i, lead] of activeLeads.entries()) {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    await DailyUpdate.create({
      lead: lead._id, agent: lead.assignedTo, date: yesterday,
      contactMade: true, contactMode: pick(['call', 'whatsapp']),
      leadStatus: lead.status, sentiment: pick(['positive', 'neutral']),
      update: pick([
        'Spoke to the client, shared 3 matching options.',
        'Client asked for a weekend site visit.',
        'Negotiating on price, waiting for owner response.',
        'Not picking up, will try again tomorrow.',
      ]),
      nextAction: pick(['Call again', 'Send brochure', 'Schedule visit']),
      nextActionDate: daysAhead(1),
      createdBy: lead.assignedTo,
    });

    // Roughly 60% have posted today's update already
    if (i % 5 < 3) {
      await DailyUpdate.create({
        lead: lead._id, agent: lead.assignedTo, date: today,
        contactMade: i % 2 === 0, contactMode: i % 2 === 0 ? 'call' : 'none',
        leadStatus: lead.status, sentiment: 'positive',
        update: 'Followed up today, client is still interested.',
        nextAction: 'Share shortlist', nextActionDate: daysAhead(2),
        createdBy: lead.assignedTo,
      });
      await Lead.findByIdAndUpdate(lead._id, { lastDailyUpdateAt: new Date() });
    }
  }
};

const seedDeals = async (users, leads, properties) => {
  const [admin, manager] = users;
  const won = leads.find((l) => l.status === 'won');
  const negotiating = leads.find((l) => l.status === 'negotiation');

  if (won) {
    await Deal.create({
      title: `${won.name} — ${properties[1].title}`,
      lead: won._id, property: properties[1]._id,
      dealValue: 7650000, commissionPercent: 2, tokenAmount: 200000,
      stage: 'closed_won', expectedCloseDate: daysAgo(10), actualCloseDate: daysAgo(8),
      notes: 'Registration completed. Client happy with the process.',
      assignedTo: won.assignedTo, createdBy: manager._id,
    });
  }

  if (negotiating) {
    await Deal.create({
      title: `${negotiating.name} — ${properties[6].title}`,
      lead: negotiating._id, property: properties[6]._id,
      dealValue: 18800000, commissionPercent: 2, tokenAmount: 100000,
      stage: 'negotiation', expectedCloseDate: daysAhead(20),
      notes: 'Owner asking 1.95 Cr, client offering 1.85 Cr.',
      assignedTo: negotiating.assignedTo, createdBy: manager._id,
    });
  }
};


const seedContacts = async (users, leads, properties) => {
  const agents = users.filter((u) => u.role === 'agent');
  const manager = users.find((u) => u.role === 'manager') || users[0];

  const defs = [
    { name: 'Rajesh Iyer', phone: '9840012345', email: 'rajesh.iyer@gmail.com', contactType: 'owner',
      company: '', designation: '', source: 'referral', notes: 'Owns two flats in Adyar, open to selling one.' },
    { name: 'Preethi Balan', phone: '9841023456', email: 'preethi.balan@gmail.com', contactType: 'buyer',
      source: 'website', notes: 'Looking for a 3 BHK near her office in Guindy.' },
    { name: 'Suresh Kumar', phone: '9842034567', email: 'suresh@skbuilders.in', contactType: 'builder',
      company: 'SK Builders', designation: 'Managing Director', source: 'walk_in',
      notes: 'Handles the Velachery and Medavakkam projects.' },
    { name: 'Fathima Noor', phone: '9843045678', email: 'fathima.noor@gmail.com', contactType: 'tenant',
      source: 'portal', notes: 'Needs a furnished 2 BHK from next month.' },
    { name: 'Advocate Venkatesh', phone: '9844056789', email: 'venkatesh.legal@gmail.com', contactType: 'advocate',
      company: 'Venkatesh & Associates', designation: 'Senior Advocate', source: 'referral',
      notes: 'Does our title verification and sale deeds.' },
    { name: 'Deepa Srinivasan', phone: '9845067890', email: 'deepa.s@hdfcbank.com', contactType: 'banker',
      company: 'HDFC Bank', designation: 'Relationship Manager — Home Loans', source: 'referral',
      notes: 'Fast pre-approvals for salaried buyers.' },
    { name: 'Mohan Raj', phone: '9846078901', contactType: 'broker', company: 'MR Realty',
      source: 'cold_call', notes: 'Co-brokes OMR inventory.' },
    { name: 'Anand Pillai', phone: '9847089012', email: 'anand.pillai@gmail.com', contactType: 'seller',
      source: 'portal', notes: 'Selling a plot in Sholinganallur, wants a quick close.' },
    { name: 'Lakshmi Interiors', phone: '9848090123', email: 'hello@lakshmiinteriors.in', contactType: 'vendor',
      company: 'Lakshmi Interiors', designation: 'Owner', source: 'referral',
      notes: 'Handover interiors and modular kitchens.' },

    // Flat buyers. Project inventory is booked against these, so the
    // client-wise view has more than one or two names in it.
    { name: 'Vignesh Raman', phone: '9849001234', email: 'vignesh.raman@gmail.com', contactType: 'buyer',
      panNumber: 'ABCPV1234K', source: 'walk_in', notes: 'Booked a 2 BHK, home loan with HDFC.' },
    { name: 'Sneha Prakash', phone: '9849102345', email: 'sneha.prakash@gmail.com', contactType: 'buyer',
      panNumber: 'BXTPS5678L', source: 'referral', notes: 'NRI buyer, signs by POA.' },
    { name: 'Arvind Menon', phone: '9849203456', email: 'arvind.menon@gmail.com', contactType: 'buyer',
      panNumber: 'CMNPA9012M', source: 'website', notes: 'Investor — holds more than one unit.' },
    { name: 'Kavya Nandakumar', phone: '9849304567', email: 'kavya.n@gmail.com', contactType: 'buyer',
      panNumber: 'DKNPK3456N', source: 'exhibition', notes: 'Wants a high floor, east facing.' },
    { name: 'Ismail Sheriff', phone: '9849405678', email: 'ismail.sheriff@gmail.com', contactType: 'buyer',
      panNumber: 'EISPS7890P', source: 'portal', notes: 'Villa buyer, cash purchase.' },
  ];

  const created = [];
  for (let i = 0; i < defs.length; i += 1) {
    const def = defs[i];
    const agent = agents[i % agents.length];
    created.push(await Contact.create({
      ...def,
      whatsapp: def.phone,
      address: { locality: pick(LOCALITIES), city: 'Chennai', state: 'Tamil Nadu' },
      isFavourite: i < 2,
      linkedLeads: i < 3 && leads[i] ? [leads[i]._id] : [],
      linkedProperties: i < 2 && properties[i] ? [properties[i]._id] : [],
      lastContactedAt: daysAgo(i + 1),
      assignedTo: agent._id,
      createdBy: manager._id,
    }));
  }
  return created;
};

const seedProspects = async (users) => {
  const agents = users.filter((u) => u.role === 'agent');
  const manager = users.find((u) => u.role === 'manager') || users[0];

  const defs = [
    { name: 'Vignesh Kumar', phone: '9900011111', email: 'vignesh.k@gmail.com', source: 'portal_99acres',
      enquiryFor: 'buy', interestedIn: '2 BHK in Velachery', budgetText: '60-70 Lakhs',
      message: 'Saw the listing online, wants photos.', status: 'new', callAttempts: 0 },
    { name: 'Kavitha Ramesh', phone: '9900022222', source: 'social_media', campaign: 'OMR Diwali Offer',
      enquiryFor: 'buy', interestedIn: 'Apartment on OMR', budgetText: 'Around 85 L',
      status: 'attempted', callAttempts: 2, lastAttemptAt: daysAgo(1), nextFollowUp: todayAt(16),
      shortlisted: true },
    { name: 'Arun Prasad', phone: '9900033333', email: 'arun.prasad@gmail.com', source: 'website',
      enquiryFor: 'rent', interestedIn: '3 BHK furnished, Anna Nagar', budgetText: '35k per month',
      status: 'contacted', callAttempts: 1, lastAttemptAt: daysAgo(2), nextFollowUp: daysAhead(2),
      message: 'Shifting from Bangalore in January.' },
    { name: 'Nithya Sundar', phone: '9900044444', source: 'walk_in', enquiryFor: 'investment',
      interestedIn: 'Plots in Sholinganallur', budgetText: '40 L', status: 'qualified',
      callAttempts: 3, lastAttemptAt: daysAgo(1), nextFollowUp: todayAt(11), shortlisted: true },
    { name: 'Hari Krishnan', phone: '9900055555', source: 'portal_magicbricks', enquiryFor: 'sell',
      interestedIn: 'Wants to list his Porur villa', status: 'contacted', callAttempts: 1,
      lastAttemptAt: daysAgo(3), nextFollowUp: daysAgo(2) },
    { name: 'Unknown caller', phone: '9900066666', source: 'cold_call', enquiryFor: 'not_sure',
      status: 'junk', dropReason: 'Wrong number, no interest', callAttempts: 2, lastAttemptAt: daysAgo(4) },
    { name: 'Meera Jain', phone: '9900077777', email: 'meera.jain@gmail.com', source: 'referral',
      enquiryFor: 'buy', interestedIn: 'Villa in ECR', budgetText: '2 Cr+', status: 'new', callAttempts: 0,
      nextFollowUp: daysAhead(3) },
    { name: 'Balaji Venkat', phone: '9900088888', source: 'portal_housing', enquiryFor: 'rent',
      interestedIn: 'Office space, Guindy', budgetText: '1.2 L per month', status: 'attempted',
      callAttempts: 1, lastAttemptAt: daysAgo(3), nextFollowUp: daysAgo(1) },
  ];

  const created = [];
  for (let i = 0; i < defs.length; i += 1) {
    created.push(await Prospect.create({
      ...defs[i],
      city: 'Chennai',
      assignedTo: agents[i % agents.length]._id,
      createdBy: manager._id,
    }));
  }
  return created;
};

const seedProjects = async (users) => {
  const manager = users.find((u) => u.role === 'manager') || users[0];
  const agents = users.filter((u) => u.role === 'agent');

  const defs = [
    {
      name: 'Casagrand Orchard', code: 'ORCHARD', legalName: 'Casagrand Orchard Residences LLP',
      builderName: 'Casagrand', projectType: 'residential_apartment', startDate: daysAgo(500),
      blocks: [
        { name: 'Block A', totalFloors: 5, unitsPerFloor: 4 },
        { name: 'Block B', totalFloors: 5, unitsPerFloor: 4 },
      ],
      unitClasses: [
        { name: 'Premium', description: 'Corner and park-facing', rateAdjustment: 400 },
        { name: 'Standard', description: 'Everything else' },
      ],
      surveyNumbers: [
        { number: '124/2A', extent: 180, extentUnit: 'cent', village: 'Velachery', taluk: 'Guindy' },
        { number: '124/2B', extent: 140, extentUnit: 'cent', village: 'Velachery', taluk: 'Guindy' },
      ],
      status: 'under_construction', reraNumber: 'TN/29/Building/0123/2024',
      approvals: ['CMDA', 'RERA'], address: { locality: 'Velachery', city: 'Chennai', state: 'Tamil Nadu', pincode: '600042' },
      possessionDate: daysAhead(420), totalLandArea: 3.2, landAreaUnit: 'acre', totalTowers: 3,
      pricePerSqft: 7400, amenities: ['Clubhouse', 'Swimming pool', 'Gym', 'Kids play area', 'Power backup'],
      unitTypes: [
        { name: '2 BHK Type A', bedrooms: 2, bathrooms: 2, builtUpArea: 1065, price: 7900000, totalUnits: 60, availableUnits: 22 },
        { name: '3 BHK Type B', bedrooms: 3, bathrooms: 3, builtUpArea: 1450, price: 10800000, totalUnits: 40, availableUnits: 15 },
      ],
      description: 'Gated community off the 100 ft Velachery main road, walking distance to the MRTS.',
    },
    {
      name: 'Radiance Mandarin', code: 'MANDARIN', legalName: 'Radiance Mandarin Private Limited',
      builderName: 'Radiance Realty', projectType: 'residential_apartment', startDate: daysAgo(1100),
      blocks: [{ name: 'Tower 1', totalFloors: 4, unitsPerFloor: 3 }],
      unitClasses: [{ name: 'Standard' }],
      surveyNumbers: [{ number: '88/1', extent: 5.5, extentUnit: 'acre', village: 'Thoraipakkam', taluk: 'Sholinganallur' }],
      status: 'ready_to_move', reraNumber: 'TN/29/Building/0456/2022',
      approvals: ['CMDA', 'RERA'], address: { locality: 'OMR Thoraipakkam', city: 'Chennai', state: 'Tamil Nadu', pincode: '600097' },
      possessionDate: daysAgo(60), totalLandArea: 5.5, landAreaUnit: 'acre', totalTowers: 4,
      pricePerSqft: 8200, amenities: ['Clubhouse', 'Tennis court', 'Jogging track', 'Amphitheatre'],
      unitTypes: [
        { name: '2 BHK', bedrooms: 2, bathrooms: 2, builtUpArea: 1180, price: 9600000, totalUnits: 80, availableUnits: 9 },
        { name: '3 BHK', bedrooms: 3, bathrooms: 3, builtUpArea: 1675, price: 13700000, totalUnits: 60, availableUnits: 6 },
      ],
      isFeatured: true,
      description: 'Ready-to-move towers on OMR with the IT corridor at the doorstep.',
    },
    {
      name: 'Green Acres Plots', code: 'ACRES', legalName: 'Alliance Green Acres LLP',
      builderName: 'Alliance Group', projectType: 'plotted_development', startDate: daysAhead(30),
      blocks: [{ name: 'Phase 1', totalFloors: 1, unitsPerFloor: 8 }],
      unitClasses: [{ name: 'Standard' }],
      surveyNumbers: [{ number: '201/3', extent: 12, extentUnit: 'acre', village: 'Sholinganallur', taluk: 'Sholinganallur' }],
      status: 'upcoming', approvals: ['DTCP'],
      address: { locality: 'Sholinganallur', city: 'Chennai', state: 'Tamil Nadu', pincode: '600119' },
      launchDate: daysAhead(45), totalLandArea: 12, landAreaUnit: 'acre',
      amenities: ['Gated entry', 'Blacktop roads', 'Street lighting', 'Underground drainage'],
      unitTypes: [
        { name: '1200 sqft plot', builtUpArea: 1200, price: 4800000, totalUnits: 90, availableUnits: 90 },
        { name: '2400 sqft plot', builtUpArea: 2400, price: 9400000, totalUnits: 30, availableUnits: 30 },
      ],
      description: 'DTCP-approved plots launching next quarter, close to the Sholinganallur junction.',
    },
    {
      name: 'Prestige Courtyards', code: 'COURT', legalName: 'Prestige Courtyards Developers',
      builderName: 'Prestige Group', projectType: 'villa_community', startDate: daysAgo(1400),
      blocks: [{ name: 'Row A', totalFloors: 1, unitsPerFloor: 6 }],
      unitClasses: [{ name: 'Premium' }],
      surveyNumbers: [{ number: '45/7', extent: 8, extentUnit: 'acre', village: 'Porur', taluk: 'Ambattur' }],
      status: 'completed', reraNumber: 'TN/29/Building/0789/2021',
      approvals: ['CMDA', 'RERA'], address: { locality: 'Porur', city: 'Chennai', state: 'Tamil Nadu', pincode: '600116' },
      possessionDate: daysAgo(400), totalLandArea: 8, landAreaUnit: 'acre',
      pricePerSqft: 9100, amenities: ['Private garden', 'Clubhouse', 'Security', 'Rainwater harvesting'],
      unitTypes: [
        { name: '4 BHK Villa', bedrooms: 4, bathrooms: 4, builtUpArea: 2850, price: 26000000, totalUnits: 42, availableUnits: 3 },
      ],
      description: 'Completed villa community; only resale inventory left.',
    },
  ];

  const created = [];
  for (let i = 0; i < defs.length; i += 1) {
    created.push(await Project.create({
      ...defs[i],
      contactPerson: { name: 'Site Sales Office', phone: '044-4000' + (1000 + i) },
      assignedTo: agents[i % agents.length]._id,
      manager: manager._id,
      salesTeam: agents.map((a) => a._id),
      createdBy: manager._id,
    }));
  }
  return created;
};

/**
 * Inventory: the actual flats, plots and villas inside each project.
 *
 * Statuses follow a fixed pattern off the running index rather than anything
 * random, so the same seed always yields the same counts and a test can assert
 * on them.
 */
const seedUnits = async (users, projects, contacts) => {
  const manager = users.find((u) => u.role === 'manager') || users[0];
  const agents = users.filter((u) => u.role === 'agent');
  const buyers = contacts.filter((c) => ['buyer', 'tenant'].includes(c.contactType));
  const clients = buyers.length ? buyers : contacts;

  // Per project: how the stack is laid out and what sits on each floor.
  const plans = {
    ORCHARD: {
      blocks: ['Block A', 'Block B'], floors: [1, 5], perFloor: 4,
      types: [
        { unitType: '2 BHK', bedrooms: 2, bathrooms: 2, carpetArea: 820, builtUpArea: 985, superBuiltUpArea: 1065, ratePerSqft: 7400, unitClass: 'Standard', parkingSlots: 1 },
        { unitType: '3 BHK', bedrooms: 3, bathrooms: 3, carpetArea: 1120, builtUpArea: 1340, superBuiltUpArea: 1450, ratePerSqft: 7450, unitClass: 'Premium', parkingSlots: 2 },
      ],
    },
    MANDARIN: {
      blocks: ['Tower 1'], floors: [1, 4], perFloor: 3,
      types: [
        { unitType: '2 BHK', bedrooms: 2, bathrooms: 2, carpetArea: 910, builtUpArea: 1090, superBuiltUpArea: 1180, ratePerSqft: 8200, unitClass: 'Standard', parkingSlots: 1 },
        { unitType: '3 BHK', bedrooms: 3, bathrooms: 3, carpetArea: 1290, builtUpArea: 1540, superBuiltUpArea: 1675, ratePerSqft: 8250, unitClass: 'Standard', parkingSlots: 2 },
      ],
    },
    ACRES: {
      blocks: ['Phase 1'], floors: [0, 0], perFloor: 8,
      types: [
        { unitType: '1200 sqft plot', bedrooms: 0, carpetArea: 1200, builtUpArea: 1200, superBuiltUpArea: 1200, ratePerSqft: 4000, unitClass: 'Standard' },
        { unitType: '2400 sqft plot', bedrooms: 0, carpetArea: 2400, builtUpArea: 2400, superBuiltUpArea: 2400, ratePerSqft: 3917, unitClass: 'Standard' },
      ],
    },
    COURT: {
      blocks: ['Row A'], floors: [0, 0], perFloor: 6,
      types: [
        { unitType: '4 BHK Villa', bedrooms: 4, bathrooms: 4, carpetArea: 2240, builtUpArea: 2620, superBuiltUpArea: 2850, ratePerSqft: 9100, unitClass: 'Premium', parkingSlots: 2 },
      ],
    },
  };

  // index % 10 -> status. Everything else stays available.
  const STATUS_CYCLE = { 3: 'booked', 6: 'sold', 8: 'blocked', 9: 'held' };
  const TAKEN = ['blocked', 'booked', 'agreement', 'registered', 'sold'];

  const created = [];
  let n = 0;

  for (const project of projects) {
    const plan = plans[project.code];
    if (!plan) continue;

    for (const block of plan.blocks) {
      for (let floor = plan.floors[0]; floor <= plan.floors[1]; floor += 1) {
        for (let i = 0; i < plan.perFloor; i += 1) {
          const spec = plan.types[(floor + i) % plan.types.length];
          const status = STATUS_CYCLE[n % 10] || 'available';
          const takenByClient = TAKEN.includes(status);
          const client = takenByClient ? clients[n % clients.length] : null;
          const letter = block.replace(/[^A-Za-z0-9]/g, '').slice(-1).toUpperCase();

          const unit = new Unit({
            project: project._id,
            block,
            floor,
            unitNumber: `${letter}-${floor}${String(i + 1).padStart(2, '0')}`,
            ...spec,
            facing: ['east', 'west', 'north', 'south'][n % 4],
            isCorner: i === 0 || i === plan.perFloor - 1,
            otherCharges: [
              { label: 'Car park', amount: (spec.parkingSlots || 0) * 350000 },
              { label: 'Corpus fund', amount: 75000 },
            ],
            status,
            client: client?._id,
            bookedAt: takenByClient ? daysAgo(5 + (n % 60)) : undefined,
            bookedBy: takenByClient ? agents[n % agents.length]._id : undefined,
            tokenAmount: takenByClient ? 200000 : 0,
            createdBy: manager._id,
            history: [{ by: manager._id, to: status, note: 'Seeded' }],
          });
          await unit.save();
          created.push(unit);
          n += 1;
        }
      }
    }
  }
  return created;
};

const seedSiteVisits = async (users, leads, properties, projects, contacts) => {
  const manager = users.find((u) => u.role === 'manager') || users[0];

  const plan = [
    { offset: 0, visitStatus: 'confirmed', timeIn: '10:30', timeOut: '', remark: 'Client confirmed on WhatsApp this morning.' },
    { offset: 0, visitStatus: 'scheduled', timeIn: '16:00', timeOut: '', remark: 'Pick up from the Velachery MRTS.' },
    { offset: 1, visitStatus: 'scheduled', timeIn: '11:00', timeOut: '', remark: 'Second visit — bringing the spouse.' },
    { offset: 3, visitStatus: 'scheduled', timeIn: '09:30', timeOut: '', remark: 'Wants to see the show flat first.' },
    { offset: -1, visitStatus: 'completed', timeIn: '15:00', timeOut: '16:20', remark: 'Liked the layout, worried about the road width.',
      interestLevel: 'interested', rating: 4, feedback: 'Asked for a corner unit quote.', objections: ['Road width', 'Maintenance charge'],
      nextAction: 'Share corner unit pricing' },
    { offset: -2, visitStatus: 'completed', timeIn: '11:00', timeOut: '12:15', remark: 'Very positive, discussing the token amount.',
      interestLevel: 'very_interested', rating: 5, feedback: 'Ready to block the unit this week.',
      nextAction: 'Collect token advance' },
    { offset: -4, visitStatus: 'no_show', timeIn: '', timeOut: '', remark: 'Did not turn up, phone switched off.' },
    { offset: -6, visitStatus: 'completed', timeIn: '17:00', timeOut: '17:45', remark: 'Budget mismatch after seeing the final price.',
      interestLevel: 'not_interested', rating: 2, feedback: 'Will look at smaller configurations.',
      objections: ['Price'] },
    { offset: -8, visitStatus: 'cancelled', timeIn: '', timeOut: '', remark: 'Client rescheduled to next month.' },
  ];

  const created = [];
  for (let i = 0; i < plan.length; i += 1) {
    const item = plan[i];
    const lead = leads[i % leads.length];
    const property = properties[i % properties.length];
    const visitDate = item.offset >= 0 ? daysAhead(item.offset) : daysAgo(-item.offset);

    created.push(await SiteVisit.create({
      ...item,
      visitDate,
      lead: lead._id,
      property: property._id,
      project: i % 3 === 0 ? projects[i % projects.length]._id : undefined,
      contact: i % 4 === 0 && contacts[i % contacts.length] ? contacts[i % contacts.length]._id : undefined,
      siteName: property.title,
      visitorCount: 1 + (i % 3),
      assignedTo: lead.assignedTo || manager._id,
      createdBy: manager._id,
    }));
  }
  return created;
};

const seedMessages = async (users, leads, contacts) => {
  const manager = users.find((u) => u.role === 'manager') || users[0];
  const admin = users.find((u) => u.role === 'admin') || users[0];
  const agents = users.filter((u) => u.role === 'agent');

  await MessageTemplate.create([
    {
      name: 'First contact — buyer enquiry', channel: 'whatsapp', category: 'intro',
      body: 'Hi {{leadName}}, this is {{agentName}} from NNC Realty. Thanks for your enquiry about {{requirement}}. '
          + 'When would be a good time for a quick call?',
      createdBy: admin._id,
    },
    {
      name: 'Site visit confirmation', channel: 'whatsapp', category: 'site_visit',
      body: 'Hi {{leadName}}, your site visit is confirmed for {{visitDate}} at {{visitTime}}. '
          + 'Location: {{siteAddress}}. Please carry an ID. — {{agentName}}, NNC Realty',
      createdBy: admin._id,
    },
    {
      name: 'Shortlist with pricing', channel: 'email', category: 'price_quote',
      subject: 'Shortlisted properties for you — NNC Realty',
      body: 'Dear {{leadName}},\n\nAs discussed, here are the options that match your requirement of {{requirement}} '
          + 'within a budget of {{budget}}.\n\n{{propertyList}}\n\nHappy to arrange a visit at your convenience.\n\n'
          + 'Warm regards,\n{{agentName}}\nNNC Realty',
      createdBy: admin._id,
    },
    {
      name: 'Follow-up after a quiet week', channel: 'whatsapp', category: 'follow_up',
      body: 'Hi {{leadName}}, just checking in on your property search. A few new options came up in {{locality}} — '
          + 'shall I send them across? — {{agentName}}',
      createdBy: admin._id,
    },
    {
      name: 'Document checklist', channel: 'email', category: 'documents',
      subject: 'Documents needed for registration',
      body: 'Dear {{leadName}},\n\nPlease keep the following ready:\n'
          + '1. PAN card\n2. Aadhaar\n3. Latest 6 months bank statement\n4. Salary slips / ITR\n5. Passport photos\n\n'
          + 'Regards,\n{{agentName}}\nNNC Realty',
      createdBy: admin._id,
    },
  ]);

  const mails = [
    {
      channel: 'email', direction: 'inbound', folder: 'inbox', isRead: false,
      subject: 'Enquiry about the 3 BHK in Adyar',
      body: 'Hello,\n\nI saw your listing for the 3 BHK in Adyar. Is it still available, and is the price negotiable? '
          + 'I can visit this weekend.\n\nThanks,\nPreethi',
      from: { name: 'Preethi Balan', email: 'preethi.balan@gmail.com' },
      lead: leads[0]?._id, contact: contacts[1]?._id,
    },
    {
      channel: 'email', direction: 'inbound', folder: 'inbox', isRead: false, isStarred: true,
      subject: 'Loan pre-approval for your client',
      body: 'Hi team,\n\nThe pre-approval for your client has come through at 82 L, valid for 60 days. '
          + 'Send across the property documents when ready.\n\nRegards,\nDeepa, HDFC Bank',
      from: { name: 'Deepa Srinivasan', email: 'deepa.s@hdfcbank.com' },
      contact: contacts[5]?._id,
    },
    {
      channel: 'email', direction: 'inbound', folder: 'inbox', isRead: true,
      subject: 'Revised price list — Casagrand Orchard',
      body: 'Please find the revised rate of Rs 7,400 per sqft effective this month. '
          + 'Corner units carry a 3% premium.',
      from: { name: 'Suresh Kumar', email: 'suresh@skbuilders.in' },
      contact: contacts[2]?._id,
    },
    {
      channel: 'email', direction: 'outbound', folder: 'sent',
      subject: 'Shortlisted properties for you — NNC Realty',
      body: 'Dear Sir,\n\nAs discussed, here are three options in Velachery within your 70 L budget. '
          + 'All three are ready to move.\n\nWarm regards,\nNNC Realty',
      to: [{ name: 'Vignesh Kumar', email: 'vignesh.k@gmail.com' }],
      lead: leads[1]?._id,
    },
    {
      channel: 'email', direction: 'outbound', folder: 'draft',
      subject: 'Site visit this Saturday?',
      body: 'Dear Madam,\n\nWould Saturday 11 AM work for a visit to Radiance Mandarin?',
      to: [{ name: 'Meera Jain', email: 'meera.jain@gmail.com' }],
    },
  ];

  for (const m of mails) {
    const owner = m.direction === 'inbound' ? manager : agents[0];
    await Message.create({
      ...m,
      from: m.from || { user: owner._id, name: owner.name, email: owner.email },
      participants: [manager._id, agents[0]._id],
      sentAt: m.folder === 'sent' ? daysAgo(1) : undefined,
      createdBy: owner._id,
      deliveryStatus: 'logged',
    });
  }

  // Internal team chatter — the Messages screen
  const notes = [
    { body: 'Team, please clear all pending daily updates before 7 PM today.', from: manager, to: agents },
    { body: 'The Adyar 3 BHK owner has agreed to 1.9 Cr. Push the two hot leads on it.', from: manager, to: agents },
    { body: 'Site visit vehicle is booked for Saturday morning — coordinate your slots.', from: agents[0], to: [manager] },
    { body: 'Casagrand has extended the Diwali offer by two weeks. Use it in your follow-ups.', from: admin, to: agents },
  ];

  for (let i = 0; i < notes.length; i += 1) {
    const n = notes[i];
    await Message.create({
      channel: 'internal',
      direction: 'outbound',
      folder: 'sent',
      subject: '',
      body: n.body,
      from: { user: n.from._id, name: n.from.name, email: n.from.email },
      to: n.to.map((u) => ({ user: u._id, name: u.name, email: u.email })),
      participants: [n.from._id, ...n.to.map((u) => u._id)],
      sentAt: daysAgo(i),
      createdBy: n.from._id,
      deliveryStatus: 'logged',
    });
  }
};

export const seedAll = async ({ keep = false, quiet = false } = {}) => {
  const log = quiet ? () => {} : console.log;

  if (!keep) {
    log('🧹 Clearing existing CRM data...');
    await Promise.all([
      Property.deleteMany({}), Lead.deleteMany({}), Activity.deleteMany({}),
      Task.deleteMany({}), DailyUpdate.deleteMany({}), Deal.deleteMany({}),
      AssignmentRule.deleteMany({}),
      Contact.deleteMany({}), Prospect.deleteMany({}), Project.deleteMany({}), Unit.deleteMany({}),
      SiteVisit.deleteMany({}), Message.deleteMany({}), MessageTemplate.deleteMany({}),
    ]);
  }

  log('👤 Seeding users...');
  const users = await seedUsers();

  log('⚙️  Seeding assignment rules...');
  const settings = await AssignmentRule.getSettings();
  settings.autoAssignEnabled = true;
  settings.strategy = 'round_robin';
  settings.eligibleAgents = users.filter((u) => u.role === 'agent').map((u) => u._id);
  settings.maxActiveLeadsPerAgent = 25;
  settings.dailyUpdateRequired = true;
  settings.updatedBy = users[0]._id;
  await settings.save();

  log('🏠 Seeding properties...');
  const properties = await seedProperties(users);

  log('👥 Seeding leads...');
  const leads = await seedLeads(users, properties);

  log('📞 Seeding activities and tasks...');
  await seedActivitiesAndTasks(users, leads, properties);

  log('📝 Seeding daily updates...');
  await seedDailyUpdates(users, leads);

  log('🤝 Seeding deals...');
  await seedDeals(users, leads, properties);

  log('🏗️  Seeding projects...');
  const projects = await seedProjects(users);

  log('📇 Seeding contacts...');
  const contacts = await seedContacts(users, leads, properties);

  log('🏢 Seeding project inventory...');
  const units = await seedUnits(users, projects, contacts);

  log('🌱 Seeding prospects...');
  const prospects = await seedProspects(users);

  log('🚗 Seeding site visits...');
  const siteVisits = await seedSiteVisits(users, leads, properties, projects, contacts);

  log('✉️  Seeding mailbox and messages...');
  await seedMessages(users, leads, contacts);

  return { users, properties, leads, projects, units, contacts, prospects, siteVisits };
};
