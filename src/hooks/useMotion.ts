import { useEffect, type RefObject } from 'react';
import gsap from 'gsap';

/**
 * Applies a subtle staggered float-in entrance to `.stagger-card` children,
 * honoring `prefers-reduced-motion: reduce`.
 */
export function useStaggerEntrance(
  containerRef: RefObject<HTMLElement | null>,
  triggerKey: string
): void {
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const cards = el.querySelectorAll('.stagger-card');
    if (cards.length === 0) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        cards,
        { y: 18, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.45,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        }
      );
    }, el);

    return () => ctx.revert();
  }, [containerRef, triggerKey]);
}
