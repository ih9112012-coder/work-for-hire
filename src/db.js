'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const { hashPassword } = require('./lib');

const root = path.join(__dirname, '..');

function open(file = path.join(root, 'database', 'workhub.db')) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8'));
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) seed(db);
  return db;
}

function seed(db) {
  const user = db.prepare('INSERT INTO users (name,email,password_hash,role,phone) VALUES (?,?,?,?,?)');
  user.run('Site Admin', 'admin@workhub.local', hashPassword('Admin123!'), 'admin', null);
  user.run('Paulius Poster', 'poster@workhub.local', hashPassword('Poster123!'), 'poster', '+370 600 00001');
  user.run('Greta Poster', 'greta@workhub.local', hashPassword('Poster123!'), 'poster', '+370 600 00002');
  user.run('Wanda Worker', 'worker@workhub.local', hashPassword('Worker123!'), 'worker', '+370 600 00003');
  user.run('Tomas Worker', 'tomas@workhub.local', hashPassword('Worker123!'), 'worker', '+370 600 00004');
  const cat = db.prepare('INSERT INTO categories (name) VALUES (?)');
  ['Moving & hauling', 'Cleaning', 'Assembly', 'Garden & yard', 'Errands & help'].forEach(c => cat.run(c));
}

module.exports = { open };
