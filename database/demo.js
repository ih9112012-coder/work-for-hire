'use strict';
// Adds realistic demo jobs for the defence. Run with: npm run demo
// It only adds data when there are no jobs yet, so it is safe to run twice.
const { open } = require('../src/db');
const db = open(process.env.DB_FILE || undefined);

if (db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n > 0) {
    console.log('Jobs already exist - nothing added.');
    process.exit(0);
}

const id = email => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;
const cat = name => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const insert = db.prepare(`INSERT INTO jobs
    (poster_id, category_id, title, description, amount, location, work_date, work_time, status, admin_note, worker_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
const apply = db.prepare('INSERT INTO applications (job_id, worker_id, message, status) VALUES (?,?,?,?)');

const p1 = id('poster@workhub.local'), p2 = id('greta@workhub.local');
const w1 = id('worker@workhub.local'), w2 = id('tomas@workhub.local');

const a = insert.run(p1, cat('Moving & hauling'), 'Move an old sofa to the bin yard', 'Two-seat sofa, 3rd floor with lift. Needs two people to carry it to the bin yard behind the building.', 35, 'Vilnius, Zirmunai', day(2), '10:00', 'approved', null, null).lastInsertRowid;
const b = insert.run(p2, cat('Cleaning'), 'Clean a small flat after renovation', 'One-room flat, 28 m2. Dust, windows and floors. Cleaning products are provided.', 60, 'Vilnius, Antakalnis', day(3), '09:00', 'approved', null, null).lastInsertRowid;
insert.run(p1, cat('Assembly'), 'Assemble a wardrobe and two shelves', 'Flat-pack wardrobe (2 doors) and two wall shelves. Tools are provided.', 45, 'Vilnius, Pasilaiciai', day(4), '16:30', 'approved', null, null);
insert.run(p2, cat('Garden & yard'), 'Rake leaves and bag them', 'Small front garden, about 40 bags of leaves. Bags are provided.', 40, 'Kaunas, Centras', day(5), '12:00', 'approved', null, null);
const e = insert.run(p1, cat('Errands & help'), 'Carry groceries for an elderly neighbour', 'Weekly shop, about 15 kg, from the shop around the corner to the 4th floor.', 15, 'Vilnius, Lazdynai', day(1), '18:00', 'assigned', null, w1).lastInsertRowid;
insert.run(p2, cat('Assembly'), 'Put up curtain rails in three rooms', 'Drill and fix three curtain rails. Drill is provided.', 30, 'Vilnius, Karoliniskes', day(-3), '11:00', 'completed', null, w2);
insert.run(p1, cat('Cleaning'), 'Wash windows in a two-storey house', 'Twelve windows, inside and outside, ladder is provided.', 70, 'Vilnius, Valakampiai', day(6), '10:00', 'pending', null, null);
insert.run(p2, cat('Moving & hauling'), 'Move a piano', 'Upright piano, no lift.', 20, 'Vilnius', day(7), '09:00', 'rejected', 'Piano moving needs a professional mover. Please raise the pay and use a company.', null);

apply.run(a, w1, 'I have a car and can come with a friend.', 'pending');
apply.run(a, w2, 'Available that morning.', 'pending');
apply.run(b, w2, 'I have cleaned flats before.', 'pending');
apply.run(e, w1, 'Happy to help.', 'accepted');
console.log('Demo jobs added. Log in as admin@workhub.local to see the pending job.');
