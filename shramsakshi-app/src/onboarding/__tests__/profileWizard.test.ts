import {
  initWizard,
  wizardReducer,
  wizardQuestion,
  wizardResult,
  reviewText,
  extractPhoneDigits,
  matchTrade,
  type WizardState,
} from '../profileWizard';

const say = (state: WizardState, text: string, confidence = 0.95) =>
  wizardReducer(state, { type: 'UTTERANCE', text, confidence });

describe('voice onboarding wizard — zero typed characters', () => {
  test('full Hindi walkthrough: name -> trade -> phone -> review -> done', () => {
    let s = initWizard('hi');
    expect(wizardQuestion(s)).toContain('नाम');

    s = say(s, 'mera naam ramesh kumar hai');
    expect(s.step).toBe('TRADE');
    expect(s.fields.name).toBe('ramesh kumar');

    s = say(s, 'main rajmistri hoon');
    expect(s.step).toBe('PHONE');
    expect(s.fields.trade).toBe('mason');

    s = say(s, 'nau aath saat saat paanch char do ek teen nau');
    expect(s.step).toBe('REVIEW');
    // spoken: 9 8 7 7 5 4 2 1 3 9
    expect(s.fields.phone).toBe('9877542139');

    const review = reviewText(s);
    expect(review).toContain('ramesh kumar');
    expect(review).toContain('राजमिस्त्री');
    expect(review).toContain('9877542139');

    s = wizardReducer(s, { type: 'CONFIRM_REVIEW' });
    expect(s.step).toBe('DONE');
    expect(wizardResult(s)).toEqual({ name: 'ramesh kumar', trade: 'mason', phone: '9877542139' });
  });

  test('phone can be skipped by voice ("nahi dena")', () => {
    let s = initWizard('hi');
    s = say(s, 'mera naam sunil');
    s = say(s, 'paint karta hoon');
    expect(s.fields.trade).toBe('painter');
    s = say(s, 'nahi dena');
    expect(s.step).toBe('REVIEW');
    expect(s.fields.phoneSkipped).toBe(true);
    expect(wizardResult(s)).toEqual({ name: 'sunil', trade: 'painter', phone: null });
  });

  test('wrong phone digit count re-asks instead of saving garbage', () => {
    let s = initWizard('hi');
    s = say(s, 'ramesh');
    s = say(s, 'helper');
    s = say(s, 'ek do teen');
    expect(s.step).toBe('PHONE');
    expect(s.error).toBe('BAD_PHONE');
    expect(s.fields.phone).toBeUndefined();
    s = say(s, 'nau aath saat saat paanch char do ek teen nau');
    expect(s.step).toBe('REVIEW');
  });

  test('low-confidence utterance never advances a step', () => {
    let s = initWizard('hi');
    s = say(s, 'mera naam ramesh', 0.42);
    expect(s.step).toBe('NAME');
    expect(s.error).toBe('LOW_CONFIDENCE');
    expect(s.fields.name).toBeUndefined();
  });

  test('unrecognized trade keeps the wizard on the question', () => {
    let s = initWizard('hi');
    s = say(s, 'ramesh kumar');
    s = say(s, 'aaj mausam achha hai');
    expect(s.step).toBe('TRADE');
    expect(s.error).toBe('NO_SPEECH');
  });

  test('trade synonyms across romanized Hinglish', () => {
    expect(matchTrade('main majdur hoon')).toBe('helper');
    expect(matchTrade('sariya modta hoon')).toBe('bar_bender');
    expect(matchTrade('paintar')).toBe('painter');
    expect(matchTrade('मजदूर')).toBe('helper');
    expect(matchTrade('doosra kaam')).toBe('other');
  });

  test('RETRY_ALL resets fields (spoken readback rejected at review)', () => {
    let s = initWizard('hi');
    s = say(say(s, 'ramesh'), 'helper');
    s = say(s, 'nau aath saat saat paanch char do ek teen nau');
    s = wizardReducer(s, { type: 'RETRY_ALL' });
    expect(s.step).toBe('NAME');
    expect(s.fields).toEqual({});
    expect(wizardResult(s)).toBeNull();
  });

  test('review utterances do not advance; only CONFIRM_REVIEW does', () => {
    let s = initWizard('hi');
    s = say(say(s, 'ramesh'), 'helper');
    s = say(s, 'nahi dena');
    s = say(s, 'mera naam galat');
    expect(s.step).toBe('REVIEW');
  });

  test('extractPhoneDigits handles digit words, digits and mixed input', () => {
    expect(extractPhoneDigits('nau aath saat saat paanch char do ek teen nau')).toBe('9877542139');
    expect(extractPhoneDigits('98 76 54 32 10')).toBe('9876543210');
    expect(extractPhoneDigits('nine eight seven six five four three two one zero')).toBe('9876543210');
    expect(extractPhoneDigits('nahi dena')).toBe('');
  });

  test('cleanName strips Devanagari lead/tail phrases (Fix 5)', () => {
    // Devanagari "मेरा नाम आयुष है।" → "आयुष"
    let s = initWizard('hi');
    s = say(s, 'मेरा नाम आयुष है।');
    expect(s.step).toBe('TRADE');
    expect(s.fields.name).toBe('आयुष');

    // Romanised "mera naam Aayush hai" → "Aayush"
    s = initWizard('hi');
    s = say(s, 'mera naam Aayush hai');
    expect(s.step).toBe('TRADE');
    expect(s.fields.name).toBe('Aayush');

    // Bare name with no lead/tail → unchanged
    s = initWizard('hi');
    s = say(s, 'Aayush');
    expect(s.step).toBe('TRADE');
    expect(s.fields.name).toBe('Aayush');

    // Devanagari with Danda punctuation "नाम रमेश।" → "रमेश"
    s = initWizard('hi');
    s = say(s, 'नाम रमेश।');
    expect(s.step).toBe('TRADE');
    expect(s.fields.name).toBe('रमेश');
  });
});
