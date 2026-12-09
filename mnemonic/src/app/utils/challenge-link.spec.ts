import {
  buildChallengeUrl,
  buildRankedShareText,
  CANONICAL_APP_URL,
  compareScoreToChallenge,
  copyTextToClipboard,
  encodeChallengeToken,
  isMobileNativeShareSupported,
  parseChallengeFromSearch,
  parseChallengeToken,
  resolveAppShareBaseUrl,
  shareChallengeText,
} from './challenge-link';

describe('challenge-link utilities', () => {
  it('round-trips ranked and daily challenge tokens and URLs', () => {
    const rankedUrl = buildChallengeUrl(
      {
        kind: 'ranked',
        mode: 'dual-feature',
        speed: 'speed',
        score: 56,
        level: 5,
        maxSpan: 7,
      },
      'https://s3p4r4trix.github.io/Mnemonic/'
    );
    expect(rankedUrl).toBe(
      'https://s3p4r4trix.github.io/Mnemonic/?c=r.dual-feature.speed.0.56.5.7'
    );
    expect(parseChallengeFromSearch(new URL(rankedUrl).search)).toEqual({
      kind: 'ranked',
      mode: 'dual-feature',
      speed: 'speed',
      score: 56,
      level: 5,
      maxSpan: 7,
    });

    // Links shared before Decoys were removed carry a '1' flag and still parse as plain ranked challenges
    expect(parseChallengeToken('r.dual-feature.speed.1.56.5.7')).toEqual({
      kind: 'ranked',
      mode: 'dual-feature',
      speed: 'speed',
      score: 56,
      level: 5,
      maxSpan: 7,
    });

    const dailyToken = encodeChallengeToken({
      kind: 'daily',
      date: '2026-12-04',
      score: 42,
      level: 4,
      maxSpan: 6,
    });
    expect(dailyToken).toBe('d.2026-12-04.42.4.6');
    expect(parseChallengeToken(dailyToken)).toEqual({
      kind: 'daily',
      date: '2026-12-04',
      score: 42,
      level: 4,
      maxSpan: 6,
    });
  });

  it('rejects malformed, unknown, or out-of-range challenge tokens at the boundary', () => {
    const invalidTokens = [
      null,
      undefined,
      '',
      '   ',
      'x.classic.normal.0.10.1.0',
      'r.unknown.normal.0.10.1.0',
      'r.classic.turbo.0.10.1.0',
      'r.classic.normal.2.10.1.0',
      'r.classic.normal.0.-5.1.0',
      'r.classic.normal.0.10.0.0',
      'r.classic.normal.0.10.1.0.extra',
      'd.2026-02-30.10.1.0',
      'd.2026-12-04.10.0.0',
      'r.classic.normal.0.99999999.1.0',
    ];
    for (const token of invalidTokens) {
      expect(parseChallengeToken(token)).toBeNull();
    }
    expect(parseChallengeFromSearch('?foo=bar')).toBeNull();
    expect(parseChallengeFromSearch('?c=r.invalid.normal.0.1.1.0')).toBeNull();
  });

  it('resolves base share URLs cleanly without existing query/hash or index.html', () => {
    expect(resolveAppShareBaseUrl('https://s3p4r4trix.github.io/Mnemonic/?c=r.classic.normal.0.10.2.3#top')).toBe(
      'https://s3p4r4trix.github.io/Mnemonic/'
    );
    expect(resolveAppShareBaseUrl('https://s3p4r4trix.github.io/Mnemonic/index.html?c=1')).toBe(
      'https://s3p4r4trix.github.io/Mnemonic/'
    );
    expect(resolveAppShareBaseUrl('file:///tmp/index.html')).toBe(CANONICAL_APP_URL);
  });

  it('compares player scores against challenge targets accurately', () => {
    const target = {
      kind: 'ranked' as const,
      mode: 'classic' as const,
      speed: 'normal' as const,
      score: 42,
      level: 4,
      maxSpan: 6,
    };
    expect(compareScoreToChallenge(56, target)).toEqual({
      status: 'beat',
      delta: 14,
      targetScore: 42,
    });
    expect(compareScoreToChallenge(42, target)).toEqual({
      status: 'tied',
      delta: 0,
      targetScore: 42,
    });
    expect(compareScoreToChallenge(36, target)).toEqual({
      status: 'short',
      delta: 6,
      targetScore: 42,
    });
  });

  it('formats ranked share text cards with and without round outcomes', () => {
    const withOutcomes = buildRankedShareText({
      mode: 'reverse',
      speed: 'speed',
      score: 56,
      level: 5,
      maxSpan: 7,
      roundOutcomes: ['perfect', 'partial', 'fail'],
      baseUrl: 'https://s3p4r4trix.github.io/Mnemonic/',
    });
    expect(withOutcomes).toBe(
      'Mnemonic Reverse Recall · Speed\n' +
        '🟩🟨🟥\n' +
        'Score: 56 · Lvl 5 · Span 7\n' +
        'Can you beat it? https://s3p4r4trix.github.io/Mnemonic/?c=r.reverse.speed.0.56.5.7'
    );

    const withoutOutcomes = buildRankedShareText({
      mode: 'classic',
      speed: 'normal',
      score: 0,
      level: 1,
      maxSpan: 0,
      roundOutcomes: [],
      baseUrl: 'https://s3p4r4trix.github.io/Mnemonic/',
    });
    expect(withoutOutcomes).toBe(
      'Mnemonic Classic · Normal\n' +
        'Score: 0 · Lvl 1 · Span 0\n' +
        'Can you beat it? https://s3p4r4trix.github.io/Mnemonic/?c=r.classic.normal.0.0.1.0'
    );
  });

  it('handles clipboard copy and native share states cleanly', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');

    try {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: jasmine.createSpy('writeText').and.resolveTo() },
        configurable: true,
      });
      expect(await copyTextToClipboard('hello')).toBe('copied');
      expect(await copyTextToClipboard('')).toBe('error');

      const shareSpy = jasmine.createSpy('share').and.resolveTo();
      Object.defineProperty(navigator, 'share', {
        value: shareSpy,
        configurable: true,
      });
      expect(await shareChallengeText('Mnemonic test')).toBe('shared');
      expect(shareSpy).toHaveBeenCalledWith({ title: 'Mnemonic Trainer', text: 'Mnemonic test' });

      const abortErr = new Error('aborted');
      abortErr.name = 'AbortError';
      shareSpy.and.rejectWith(abortErr);
      expect(await shareChallengeText('Mnemonic test')).toBe('cancelled');

      const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
      try {
        Object.defineProperty(window, 'matchMedia', {
          value: (query: string) => ({ matches: query === '(pointer: coarse)' }),
          configurable: true,
        });
        expect(isMobileNativeShareSupported()).toBeTrue();

        Object.defineProperty(window, 'matchMedia', {
          value: () => ({ matches: false }),
          configurable: true,
        });
        expect(isMobileNativeShareSupported()).toBeFalse();
      } finally {
        if (originalMatchMedia) {
          Object.defineProperty(window, 'matchMedia', originalMatchMedia);
        }
      }

      shareSpy.and.rejectWith(new Error('failed'));
      expect(await shareChallengeText('Mnemonic test')).toBe('error');
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['clipboard'];
      }
      if (originalShare) {
        Object.defineProperty(navigator, 'share', originalShare);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['share'];
      }
    }
  });
});
