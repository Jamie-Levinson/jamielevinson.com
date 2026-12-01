'use client';

import { useEffect } from 'react';
import { playClick, playStrum, playTick, unlockAudio } from '@/lib/sound';

/**
 * Page-level sound controller.
 *
 * Unlocks Web Audio on the first gesture (including iOS Safari touchstart/touchend), plays pitched
 * hover ticks on desktop, plays pitched tap ticks on mobile (where there is no hover), and plays
 * subtle clicks on desktop link presses.
 */
export default function SoundEffects() {
  useEffect(() => {
    let lastTouchTapAt = 0;

    const unlock = () => {
      unlockAudio();
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-sound]');
      if (!target) return;
      if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;

      const kind = target.dataset.sound;
      const pitch = Number(target.dataset.pitch) || 1100;
      if (kind === 'tick') {
        const gain = target.dataset.gain ? Number(target.dataset.gain) : undefined;
        playTick(pitch, gain);
      } else if (kind === 'strum') {
        playStrum(pitch);
      }
    };

    // On touch screens there is no hover: give links and section titles their pitched tactile pop on tap.
    const onPointerDown = (event: PointerEvent) => {
      unlockAudio();
      if (event.pointerType !== 'touch') return;
      const target = (event.target as Element | null)?.closest<HTMLElement>('a[data-sound], h2[data-sound]');
      if (!target) return;

      lastTouchTapAt = performance.now();
      const kind = target.dataset.sound;
      const pitch = Number(target.dataset.pitch) || 1100;
      if (kind === 'tick') {
        const gain = target.dataset.gain ? Number(target.dataset.gain) : undefined;
        playTick(pitch, gain, true);
      } else if (kind === 'strum') {
        playStrum(pitch, true);
      }
    };

    const onClick = (event: MouseEvent) => {
      // Skip synthetic click right after a touch tap so links do not double-sound on mobile.
      if (performance.now() - lastTouchTapAt < 500) return;
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[data-sound]');
      if (link) playClick();
    };

    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('touchend', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('click', onClick, { passive: true });

    return () => {
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('touchend', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('click', onClick);
    };
  }, []);

  return null;
}
