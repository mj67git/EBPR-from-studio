import { describe, expect, it } from 'vitest';
import { parseResultPrompt } from './resultPrompt';

describe('parseResultPrompt', () => {
  it('separates label and unit around the blank', () => {
    expect(parseResultPrompt('v(R11)=       lit')).toEqual({ label: 'v(R11)=', unit: 'lit' });
    expect(parseResultPrompt('T=         °C')).toEqual({ label: 'T=', unit: '°C' });
    expect(parseResultPrompt('وزن ورودی =     kg')).toEqual({ label: 'وزن ورودی =', unit: 'kg' });
    expect(parseResultPrompt('m= ..... kg')).toEqual({ label: 'm=', unit: 'kg' });
  });

  it('handles prompts without a unit or without "="', () => {
    expect(parseResultPrompt('pH =')).toEqual({ label: 'pH =', unit: '' });
    expect(parseResultPrompt('Appearance ....')).toEqual({ label: 'Appearance', unit: '' });
  });

  it('returns null when no value is requested', () => {
    expect(parseResultPrompt('-')).toBeNull();
    expect(parseResultPrompt('   ')).toBeNull();
  });
});
