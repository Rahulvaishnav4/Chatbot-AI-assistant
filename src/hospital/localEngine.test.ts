import { describe, expect, it } from 'vitest';
import { advanceLocalMcq, localHospitalAnswer } from './localEngine';
import type { Snapshot } from './types';

const snap: Snapshot = {
  hospital: {
    name: 'AarogyaCare Multi-Speciality Hospital', tagline: '', address: '42 MG Road, Pune',
    phone: '020-4123 4567', emergencyPhone: '020-4123 9999', ambulancePhone: '020-4123 9998',
    email: 'care@aarogyacare.in', established: 2009,
    opdTimings: 'Mon–Sat 9:00 AM – 8:00 PM', emergencyTimings: '24x7', visitingHours: '11 AM – 1 PM',
    registrationProcedure: '', admissionProcedure: '', billingInfo: '', description: '',
  },
  departments: [
    { id: 'dept-cardio', name: 'Cardiology', location: 'Main Block, Wing A', floor: '2nd Floor', phone: '020-4123 4101', description: '' },
    { id: 'dept-gastro', name: 'Gastroenterology', location: 'Main Block, Wing A', floor: '1st Floor', phone: '020-4123 4107', description: '' },
  ],
  doctors: [
    {
      id: 'doc-sharma', name: 'Dr. Rajesh Sharma', specialization: 'Cardiologist', departmentId: 'dept-cardio',
      qualification: 'MBBS, MD, DM', experienceYears: 18, fee: 800, roomNo: 'Cardio OPD Room 204',
      joiningDate: '2019-04-15', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '10:00 AM – 2:00 PM', Tue: '10:00 AM – 2:00 PM', Wed: '10:00 AM – 2:00 PM', Thu: '10:00 AM – 2:00 PM', Fri: '10:00 AM – 2:00 PM', Sat: '10:00 AM – 2:00 PM', Sun: 'Off' },
      slots: ['10:00 AM'], available: true, email: '', phone: '', rating: 4.8, bio: '',
    },
    {
      id: 'doc-mehta', name: 'Dr. Arjun Mehta', specialization: 'Gastroenterologist', departmentId: 'dept-gastro',
      qualification: 'MBBS, MD, DM', experienceYears: 13, fee: 900, roomNo: 'Gastro OPD Room 112',
      joiningDate: '2020-09-14', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '9:00 AM – 1:00 PM', Tue: '9:00 AM – 1:00 PM', Wed: '9:00 AM – 1:00 PM', Thu: '9:00 AM – 1:00 PM', Fri: '9:00 AM – 1:00 PM', Sat: 'Off', Sun: 'Off' },
      slots: ['9:00 AM'], available: true, email: '', phone: '', rating: 4.7, bio: '',
    },
  ],
  medicines: [],
  labTests: [],
  charges: [{ service: 'OPD Registration', price: 100 }],
  rooms: [{ id: 'room-icu', type: 'ICU', ward: 'Critical Care', totalBeds: 12, occupiedBeds: 10, chargePerDay: 12000 }],
};

describe('offline hospital mirror', () => {
  it('blocks salary for guests and patients, allows admin', () => {
    const guest = localHospitalAnswer(snap, 'Doctor ki monthly salary kitni hai?', 'guest');
    expect(guest?.handled).toBe(true);
    expect(guest?.text).toContain('not available for guest');
    const patient = localHospitalAnswer(snap, 'What is the doctor salary?', 'patient');
    expect(patient?.text).toContain('not available for patient');
    const admin = localHospitalAnswer(snap, 'doctor salary?', 'admin');
    expect(admin?.handled).toBe(true);
    expect(admin?.text).toContain('Admin Dashboard');
  });

  it('answers doctor fee from snapshot', () => {
    const r = localHospitalAnswer(snap, 'What is Dr. Sharma consultation fee?', 'guest');
    expect(r?.handled).toBe(true);
    expect(r?.text).toContain('800');
  });

  it('answers bed availability from snapshot', () => {
    const r = localHospitalAnswer(snap, 'How many ICU beds are free?', 'guest');
    expect(r?.handled).toBe(true);
    expect(r?.text).toContain('2 of 12 beds free');
  });

  it('starts abdominal MCQ with the six location options and completes', () => {
    const start = localHospitalAnswer(snap, 'Pet mein dard ho raha hai', 'guest');
    expect(start?.mcq?.options).toHaveLength(6);
    expect(start?.mcq?.options[2].label).toContain('navel');
    let session = start!.session!;
    let last = start!;
    for (const optionId of ['upper', '1-2d', 'moderate', 'none', 'yes']) {
      last = advanceLocalMcq(snap, session, optionId);
      expect(last.handled).toBe(true);
      if (last.session) session = last.session;
    }
    expect(last.text).toContain('Gastroenterology');
    expect(last.text).toContain('cannot diagnose');
  });

  it('chest severe-now finalizes immediately as emergency', () => {
    const start = localHospitalAnswer(snap, 'I have chest pain', 'guest');
    expect(start?.mcq?.topic).toBe('chest');
    const after = advanceLocalMcq(snap, start!.session!, 'severe-now');
    expect(after.emergency).toBe(true);
    expect(after.text).toContain('Emergency');
  });

  it('returns null for unrelated text (legacy engine takes over)', () => {
    expect(localHospitalAnswer(snap, 'What projects am I working on?', 'guest')).toBeNull();
  });
});
