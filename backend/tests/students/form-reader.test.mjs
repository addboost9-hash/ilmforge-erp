/**
 * Reading a filled paper admission form. Whatever the AI model returns is
 * cleaned before it reaches the admission wizard: values are put in the
 * forms the app stores, and a value that cannot be right is left for the
 * office to fill in (and named, so they know where to look).
 */
import { describe, it, expect } from 'vitest';
import mod from '../../src/services/formReader.service.js';

const { cleanFields, cleanPhotoBox, parseFiles } = mod;

describe('cleaning what was read from the form', () => {
  it('keeps the admission form fields and drops anything else', () => {
    const r = cleanFields({ name: '  Ayesha  Khan ', fatherName: 'Tariq Mehmood', salary: '90000', unclear: ['fatherName', 'nonsense'] });
    expect(r.fields).toEqual({ name: 'Ayesha Khan', fatherName: 'Tariq Mehmood' });
    expect(r.unclear).toEqual(['fatherName']);
  });

  it('reads dates day first, as written in Pakistan', () => {
    expect(cleanFields({ dob: '04/05/2017' }).fields.dob).toBe('2017-05-04');
    expect(cleanFields({ dob: '4-5-17' }).fields.dob).toBe('2017-05-04');
    expect(cleanFields({ dob: '2017-05-04' }).fields.dob).toBe('2017-05-04');
    const bad = cleanFields({ dob: '31/02/2017' });
    expect(bad.fields.dob).toBeUndefined();
    expect(bad.unclear).toContain('dob');
    expect(cleanFields({ admissionDate: '01/01/2099' }).unclear).toContain('admissionDate');
  });

  it('formats CNICs and phones, and flags ones with digits missing', () => {
    const r = cleanFields({ fatherCnic: '35202 1234567 1', bFormNo: '3520212345', emergencyPhone: '+92 300 1234567', motherPhone: '0300-12345' });
    expect(r.fields.fatherCnic).toBe('35202-1234567-1');
    expect(r.fields.emergencyPhone).toBe('03001234567');
    expect(r.fields.bFormNo).toBeUndefined();
    expect(r.fields.motherPhone).toBeUndefined();
    expect(r.unclear).toEqual(expect.arrayContaining(['bFormNo', 'motherPhone']));
  });

  it('understands gender and blood group as people write them', () => {
    expect(cleanFields({ gender: 'girl' }).fields.gender).toBe('Female');
    expect(cleanFields({ gender: 'M' }).fields.gender).toBe('Male');
    expect(cleanFields({ bloodGroup: 'B positive' }).fields.bloodGroup).toBe('B+');
    expect(cleanFields({ bloodGroup: 'unknown' }).unclear).toContain('bloodGroup');
  });

  it('treats N/A and dashes as empty', () => {
    expect(cleanFields({ allergies: 'N/A', caste: '—', motherOccupation: 'nil' }).fields).toEqual({});
  });
});

describe('pages sent to the reader', () => {
  const png = 'data:image/png;base64,' + Buffer.from('x'.repeat(100)).toString('base64');
  it('accepts photos and PDFs', () => {
    expect(parseFiles([png, { data: png.replace('image/png', 'application/pdf') }]).map((p) => p.kind)).toEqual(['image', 'pdf']);
  });
  it('refuses other files and too many pages', () => {
    expect(() => parseFiles(['data:text/html;base64,PGI+'])).toThrow(/not a photo/);
    expect(() => parseFiles(Array(7).fill(png))).toThrow(/at most/);
  });
});

describe('where the AI saw the photo pasted on the form', () => {
  it('keeps a box on the page, in parts of the page', () => {
    expect(cleanPhotoBox({ page: 1, x: 0.08, y: 0.2, w: 0.17, h: 0.16 }, 2)).toEqual({ page: 1, x: 0.08, y: 0.2, w: 0.17, h: 0.16 });
    expect(cleanPhotoBox({ x: '0.1', y: '0.1', w: '0.2', h: '0.2' }, 1).page).toBe(1);
  });
  it('reads boxes given in per cent or in thousandths', () => {
    expect(cleanPhotoBox({ page: 2, x: 8, y: 20, w: 17, h: 16 }, 2)).toEqual({ page: 2, x: 0.08, y: 0.2, w: 0.17, h: 0.16 });
    expect(cleanPhotoBox({ x: 80, y: 200, w: 170, h: 160 }, 1)).toEqual({ page: 1, x: 0.08, y: 0.2, w: 0.17, h: 0.16 });
  });
  it('drops a box that cannot be a photo on the form', () => {
    expect(cleanPhotoBox(null, 1)).toBeNull();
    expect(cleanPhotoBox({ x: 0.1, y: 0.1, w: 0.9, h: 0.9 }, 1)).toBeNull(); // the whole page
    expect(cleanPhotoBox({ x: 0.1, y: 0.1, w: 0.01, h: 0.01 }, 1)).toBeNull(); // a speck
    expect(cleanPhotoBox({ x: 0.8, y: 0.1, w: 0.3, h: 0.2 }, 1)).toBeNull(); // off the page
    expect(cleanPhotoBox({ page: 3, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 2)).toBeNull(); // no such page
    expect(cleanPhotoBox({ x: -0.1, y: 0.1, w: 0.2, h: 0.2 }, 1)).toBeNull();
    expect(cleanPhotoBox({ x: 'left', y: 0.1, w: 0.2, h: 0.2 }, 1)).toBeNull();
  });
  it('is not one of the fields', () => {
    expect(cleanFields({ name: 'Ali', photoBox: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }).fields).toEqual({ name: 'Ali' });
  });
});
