/**
 * The scan admission form (frontend/src/pages/admission/scanForm.js): its
 * boxes, circles, photo box and student code laid out without overlapping
 * and clear of the corner squares; the student code read back exactly; and
 * the word list that puts right what OCR misreads in handwritten capitals
 * (nameWords.js). scanForm.js imports the print helper, which needs a
 * browser, so its layout is checked through a small stand-in of it.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../frontend/src/utils/print', () => ({ printHTML: () => {} }));
vi.mock('../../../frontend/src/api/client', () => ({ default: {} }));
const form = await import('../../../frontend/src/pages/admission/scanForm.js');
const { snapWord, isKnownWord } = await import('../../../frontend/src/pages/admission/nameWords.js');
const { MARK, BAR, BUBBLE_R } = await import('../../../frontend/src/pages/exams/omrSheet.js');

const rect = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe('the scan admission form', () => {
  const boxes = form.FIELDS.flatMap((f) => form.boxesOf(f).map((b) => ({ key: f.key, ...rect(b.x, b.y, b.w, b.h) })));
  const circles = form.GENDER.options.map((o) => ({ key: 'gender', ...rect(o.x - BUBBLE_R, form.GENDER.y - BUBBLE_R, 2 * BUBBLE_R, 2 * BUBBLE_R) }));
  const photo = { key: 'photo', ...rect(form.PHOTO.x, form.PHOTO.y, form.PHOTO.w, form.PHOTO.h) };
  const code = form.codeCells().map((c) => ({ key: 'code', ...rect(c.x, c.y, c.w, c.h) }));
  const marks = MARK.centers.map(([cx, cy]) => rect(cx - MARK.size / 2 - 2, cy - MARK.size / 2 - 2, MARK.size + 4, MARK.size + 4));
  const bar = rect(BAR.x, BAR.y, BAR.w, BAR.h);

  it('has the fields a new admission needs, and the boxes for them', () => {
    expect(form.FIELDS.map((f) => f.key)).toEqual(['name', 'fatherName', 'dob', 'className', 'sectionName', 'rollNo', 'emergencyPhone', 'bFormNo', 'fatherCnic', 'motherName', 'address', 'city', 'prevSchoolName']);
    expect(form.boxesOf(form.FIELDS.find((f) => f.key === 'bFormNo'))).toHaveLength(13);
    expect(form.boxesOf(form.FIELDS.find((f) => f.key === 'emergencyPhone'))).toHaveLength(11);
    expect(form.boxesOf(form.FIELDS.find((f) => f.key === 'address'))).toHaveLength(58); // two lines
    const dob = form.boxesOf(form.FIELDS.find((f) => f.key === 'dob'));
    expect(dob[2].x - dob[1].x).toBe(8); // a gap after the day and after the month
  });

  it('keeps every box, circle, the photo and the code on the page, apart, and clear of the corner squares and bar', () => {
    const all = [...boxes, ...circles, photo, ...code];
    for (const a of all) {
      expect(a.x0).toBeGreaterThan(15);
      expect(a.x1).toBeLessThan(195);
      expect(a.y1).toBeLessThan(270);
      for (const m of [...marks, bar]) expect(overlap(a, m)).toBe(false);
    }
    // Boxes of one field share their sides; different fields and parts do not touch.
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        if (all[i].key === all[j].key) continue;
        expect(overlap(all[i], all[j]), `${all[i].key} / ${all[j].key}`).toBe(false);
      }
    }
  });

  it('the student code on a form printed for a student reads back as that student, and only on this form', () => {
    const bits = form.encodeFormStudent(4321);
    expect(bits).toHaveLength(32);
    expect(form.decodeFormStudent(bits)).toBe(4321);
    expect(form.decodeFormStudent(Array(32).fill(false))).toBeNull();
    const one = [...bits]; one[5] = !one[5];
    expect(form.decodeFormStudent(one)).toBeNull();
  });
});

describe('the word list', () => {
  it('puts right letters OCR takes for others in handwritten capitals', () => {
    expect(snapWord('ALT', 3)).toBe('ALI'); // I read as T
    expect(snapWord('BIBT', 4)).toBe('BIBI');
    expect(snapWord('NOUSAF', 6)).toBe('YOUSAF'); // Y read as N
    expect(snapWord('QURESHT', 7)).toBe('QURESHI');
    expect(snapWord('GUIRANWALA', 10)).toBe('GUJRANWALA'); // J read as I
    expect(snapWord('WEHMOOD', 7)).toBe('MEHMOOD'); // M read as W
  });

  it('a letter dropped or doubled, or two dropped from a longer word', () => {
    expect(snapWord('SHOOL', 6)).toBe('SCHOOL');
    expect(snapWord('HOUE', 5)).toBe('HOUSE');
    expect(snapWord('HOE', 5)).toBe('HOUSE');
    expect(snapWord('PERVEEZ', 6)).toBe('PERVEZ');
  });

  it('leaves a word that is known, or not close to one word only, or a different kind of mistake', () => {
    expect(snapWord('AHMED', 5)).toBe('AHMED');
    expect(isKnownWord('nasreen')).toBe(true);
    expect(snapWord('XYZQW', 5)).toBe('XYZQW'); // nothing like it
    expect(snapWord('ALIA', 4)).toBe('ALIA');
    expect(snapWord('ZARK', 4)).toBe('ZARK'); // K for A is not a known confusion: ZARA is not forced
    expect(snapWord('AB', 2)).toBe('AB'); // too short to judge
  });
});
