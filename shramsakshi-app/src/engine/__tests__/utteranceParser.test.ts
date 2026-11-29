import { parseUtterance, parseNumberExpr, CONFIDENCE_THRESHOLD } from '../utteranceParser';

const num = (s: string) => parseNumberExpr(s.split(' '), 0)?.value;

describe('Suite 3 (Python parity): Hinglish / code-switched parser', () => {
  test('"do ghanta overtime, teen sau rupaye kharchi" -> OT=2.0, kharchi=300', () => {
    const p = parseUtterance('do ghanta overtime, teen sau rupaye kharchi');
    expect(p.overtimeHours).toBe(2);
    expect(p.kharchiAmount).toBe(300);
    expect(p.kharchiExplicitZero).toBe(false);
  });

  test('"aadha din, kharchi kuch nahi" -> 4.0h, kharchi=0 explicit', () => {
    const p = parseUtterance('aadha din, kharchi kuch nahi');
    expect(p.spokenHours).toBe(4);
    expect(p.halfDay).toBe(true);
    expect(p.kharchiAmount).toBe(0);
    expect(p.kharchiExplicitZero).toBe(true);
  });

  test('missing kharchi triggers a spoken follow-up, never a silent zero', () => {
    const p = parseUtterance('kaam khatam ho gaya, aath ghante');
    expect(p.intent).toBe('CHECK_OUT');
    expect(p.spokenHours).toBe(8);
    expect(p.kharchiAmount).toBeUndefined();
    expect(p.needsFollowup).toHaveLength(1);
    expect(p.needsFollowup[0].field).toBe('kharchi');
    expect(p.needsFollowup[0].question).toContain('kuch nahi');
  });

  test('confidence 0.42 -> LOW_AUDIO_CONFIDENCE', () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.65);
    const p = parseUtterance('aath ghante, teen sau kharchi', 0.42);
    expect(p.status).toBe('LOW_AUDIO_CONFIDENCE');
  });

  test('confidence exactly at the threshold is still OK', () => {
    expect(parseUtterance('aath ghante', 0.65).status).toBe('OK');
  });
});

describe('Hinglish number grammar', () => {
  test.each([
    ['do hazaar paanch sau', 2500],
    ['bees hazaar', 20000],
    ['sade paanch', 5.5],
    ['paune teen', 2.75],
    ['sava do', 2.25],
    ['dhai sau', 250],
    ['dedh', 1.5],
    ['aadha', 0.5],
    ['paune ek', 0.75],
    ['sau', 100],
    ['saat sau', 700],
    ['nau sau', 900],
    ['ek hazaar do sau', 1200],
    ['paanch hazaar', 5000],
    ['300', 300],
    ['1.5', 1.5],
    ['0', 0],
    ['sat sau', 700],
    ['chhe hazaar', 6000],
  ])('%s -> %s', (expr, expected) => {
    expect(num(expr)).toBe(expected);
  });

  test('non-number token returns null', () => {
    expect(parseNumberExpr('kharchi'.split(' '), 0)).toBeNull();
    expect(parseNumberExpr('zero'.split(' '), 0)).toBeNull(); // handled by the kharchi negation branch, not the number parser
  });
});

describe('hours and overtime extraction', () => {
  test.each([
    ['aath ghanta kaam kiya', 8],
    ['dedh ghanta', 1.5],
    ['aadha ghanta', 0.5],
    ['paune do ghante', 1.75],
    ['sade chaar ghante', 4.5],
    ['8 hours', 8],
    ['poora din', 8],
    ['aadha din', 4],
  ])('%s -> %s hours', (expr, expected) => {
    expect(parseUtterance(expr).spokenHours).toBe(expected);
  });

  test('unmarked second hours expression is treated as overtime', () => {
    const p = parseUtterance('aath ghanta, do ghanta overtime');
    expect(p.spokenHours).toBe(8);
    expect(p.overtimeHours).toBe(2);
  });

  test('unrealistic hours are flagged transparently', () => {
    const p = parseUtterance('bees ghante kaam kiya');
    expect(p.suspicious).toContain('HOURS_UNREALISTIC');
  });
});

describe('intent routing', () => {
  test.each([
    ['main pahunch gaya aaj', 'CHECK_IN'],
    ['hazir hoon', 'CHECK_IN'],
    ['kaam khatam ho gaya', 'CHECK_OUT'],
    ['ab nikal raha hoon', 'CHECK_OUT'],
    ['mera kitna baki hai', 'BALANCE_QUERY'],
    ['report bana do', 'REPORT'],
  ])('%s -> %s', (expr, expected) => {
    expect(parseUtterance(expr).intent).toBe(expected);
  });
});

describe('full checkout utterances', () => {
  test('complete checkout parses with zero follow-ups', () => {
    const p = parseUtterance('kaam khatam, aath ghante, teen sau kharchi');
    expect(p.intent).toBe('CHECK_OUT');
    expect(p.spokenHours).toBe(8);
    expect(p.kharchiAmount).toBe(300);
    expect(p.needsFollowup).toHaveLength(0);
  });

  test('checkout with English code-switching', () => {
    const p = parseUtterance('check out, 8 hours, kharchi teen sau');
    expect(p.intent).toBe('CHECK_OUT');
    expect(p.spokenHours).toBe(8);
    expect(p.kharchiAmount).toBe(300);
  });

  test('checkout with explicit zero kharchi via "nahi"', () => {
    const p = parseUtterance('kaam band kar diya, do ghanta overtime, kharchi nahi');
    expect(p.intent).toBe('CHECK_OUT');
    expect(p.overtimeHours).toBe(2);
    expect(p.kharchiAmount).toBe(0);
    expect(p.kharchiExplicitZero).toBe(true);
    // Worker gave OT but no base hours -> the app must still ask for total hours
    expect(p.needsFollowup).toHaveLength(1);
    expect(p.needsFollowup[0].field).toBe('hours');
  });

  test('checkout missing hours AND kharchi asks both questions', () => {
    const p = parseUtterance('kaam khatam ho gaya');
    const fields = p.needsFollowup.map((f) => f.field).sort();
    expect(fields).toEqual(['hours', 'kharchi']);
  });
});

describe('Day-1 deal setup', () => {
  test('one-sentence deal lock extracts names and rates', () => {
    const p = parseUtterance('naya kaam shuru, thekedar ramesh, site laxmi nagar, din ka saat sau, overtime ka sau');
    expect(p.intent).toBe('DEAL_SETUP');
    expect(p.contractorName).toBe('ramesh');
    expect(p.siteName).toBe('laxmi nagar');
    expect(p.dailyRate).toBe(700);
    expect(p.overtimeRate).toBe(100);
    expect(p.needsFollowup).toHaveLength(0);
  });

  test('rate stated before "din" also parses', () => {
    const p = parseUtterance('naya kaam, thekedar sita, site vidisha, saat sau din ka');
    expect(p.dailyRate).toBe(700);
  });

  test('missing deal fields ask exactly the right questions', () => {
    const p = parseUtterance('naya kaam shuru');
    const fields = p.needsFollowup.map((f) => f.field).sort();
    expect(fields).toEqual(['contractor_name', 'daily_rate', 'site_name']);
  });

  test('"aadha din" inside a deal sentence is never misread as a rate', () => {
    const p = parseUtterance('naya kaam, thekedar ramesh, site bhopal, aadha din');
    expect(p.dailyRate).toBeUndefined();
    expect(p.halfDay).toBe(true);
  });
});

describe('kharchi amount placement variants', () => {
  test.each([
    ['aath ghanta kaam kiya, paanch sau rupaye kharchi laga', 500],
    ['aath ghanta, kharchi teen sau', 300],
    ['aath ghanta, 450 kharchi', 450],
    ['aath ghanta, kharchi 250', 250],
    ['aath ghanta, ek hazaar paanch sau kharchi', 1500],
  ])('%s -> kharchi %s', (expr, expected) => {
    expect(parseUtterance(expr).kharchiAmount).toBe(expected);
  });
});

describe('parser robustness (deterministic fuzz)', () => {
  /** Tiny seeded LCG so failures are exactly reproducible; rand(n) scales to [0, n). */
  function makeRng(seed: number) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return (n: number): number => {
      s = (s * 16807) % 2147483647;
      return ((s - 1) / 2147483646) * n;
    };
  }

  const SOUP_POOL = [
    'do', 'teen', 'sau', 'hazaar', 'sade', 'paune', 'sava', 'aadha', 'dhai', 'dedh',
    'ghanta', 'ghante', 'din', 'overtime', 'kharchi', 'ka', 'ke', 'rupaye', 'kuch', 'nahi',
    'naya', 'kaam', 'site', 'theke', 'pahunch', 'khatam', 'kitna', 'report', ',', 'rs',
    '300', '0', '1.5', '7', '25', 'zero',
  ];

  test('random token soup never crashes and never yields non-finite amounts', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const rand = makeRng(seed);
      const len = 1 + Math.floor(rand(14));
      const words: string[] = [];
      for (let i = 0; i < len; i++) words.push(SOUP_POOL[Math.floor(rand(SOUP_POOL.length))]);
      const p = parseUtterance(words.join(' '));
      for (const v of [p.spokenHours, p.overtimeHours, p.kharchiAmount, p.dailyRate, p.overtimeRate]) {
        if (v !== undefined) expect(Number.isFinite(v) && v >= 0).toBe(true);
      }
    }
  });

  test('number-word soup never yields negative, NaN or infinite values', () => {
    const NUM_POOL = ['do', 'teen', 'char', 'paanch', 'chhe', 'saat', 'nau', 'bees', 'sau', 'hazaar', 'sade', 'paune', 'sava', 'aadha', 'dhai', 'dedh', '5', '0', '1.5', 'ka'];
    for (let seed = 1; seed <= 600; seed++) {
      const rand = makeRng(seed);
      const len = 1 + Math.floor(rand(7));
      const words: string[] = [];
      for (let i = 0; i < len; i++) words.push(NUM_POOL[Math.floor(rand(NUM_POOL.length))]);
      const parsed = parseNumberExpr(words, 0);
      if (parsed) {
        expect(Number.isFinite(parsed.value) && parsed.value >= 0 && parsed.value < 1e9).toBe(true);
        expect(parsed.end).toBeGreaterThan(0);
      }
    }
  });
});
