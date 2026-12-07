import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { CciLogo } from './CryptoIcons';

interface WelcomeCinemaProps {
  onComplete: () => void;
}

export function WelcomeCinema({ onComplete }: WelcomeCinemaProps) {
  const [scene, setScene] = useState<1 | 2>(1);
  const [animationEnded, setAnimationEnded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Subtle gold particle canvas field for Scene 1 & 2
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 46 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: Math.random() * 1.6 + 0.5,
      vx: (Math.random() - 0.5) * 0.25,
      vy: -Math.random() * 0.35 - 0.08,
      alpha: Math.random() * 0.55 + 0.15,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        if (!prefersReduced) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -4) p.y = canvas.height + 4;
          if (p.x < -4) p.x = canvas.width + 4;
          if (p.x > canvas.width + 4) p.x = -4;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(212, 175, 55, ${p.alpha})`;
        ctx.fill();
      }
      if (!prefersReduced) {
        animId = requestAnimationFrame(draw);
      }
    };
    draw();

    return () => {
      window.removeEventListener('resize', resize);
      if (animId) cancelAnimationFrame(animId);
    };
  }, []);

  // Scene progression: Scene 1 (0 - 1.7s) -> Scene 2 -> settle & wait manually for CONTINUE ACCESS
  useEffect(() => {
    const t1 = setTimeout(() => setScene(2), 1700);
    const tEnd = setTimeout(() => setAnimationEnded(true), 2550);

    return () => {
      clearTimeout(t1);
      clearTimeout(tEnd);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050507] flex flex-col items-center justify-center px-6 overflow-hidden select-none"
      role="dialog"
      aria-label="Welcome to Crypto Cloud Investments"
    >
      {/* Ambient Radial Gold Lighting */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(212,175,55,0.16) 0%, rgba(212,175,55,0.04) 32%, rgba(5,5,7,0.98) 72%)',
        }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" />

      <div className="relative z-10 max-w-3xl w-full text-center flex flex-col items-center">
        <AnimatePresence mode="wait">
          {scene === 1 ? (
            <motion.div
              key="scene-1"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center gap-7"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              >
                <CciLogo size="xl" animated />
              </motion.div>

              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25, duration: 0.6 }}
                className="text-sm sm:text-base md:text-lg tracking-[0.28em] font-semibold text-[#F5E1A4] cci-gold-glow"
              >
                WELCOME TO CRYPTO CLOUD INVESTMENTS
              </motion.p>

              <div className="w-44 h-px cci-shimmer-line" />
            </motion.div>
          ) : (
            <motion.div
              key="scene-2"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center gap-4"
            >
              <CciLogo size="lg" animated />

              <h1 className="font-display text-3xl sm:text-5xl md:text-6xl font-bold tracking-[0.06em] cci-gold-text cci-gold-glow [text-wrap:balance]">
                CRYPTO CLOUD INVESTMENTS
              </h1>

              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.2, duration: 0.45 }}
                className="text-lg sm:text-xl font-semibold tracking-[0.35em] text-[#D4AF37]"
              >
                CCI
              </motion.p>

              <motion.p
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45, duration: 0.5 }}
                className="text-base sm:text-lg text-[#E5E7EB] font-light tracking-wide mt-2"
              >
                Your Gateway to the World of Digital Assets.
              </motion.p>

              <AnimatePresence>
                {animationEnded && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45 }}
                    className="mt-7 flex flex-col items-center gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={onComplete}
                      className="min-h-[48px] px-7 py-3 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57E] to-[#C89B2B] text-[#070709] text-xs sm:text-sm font-bold tracking-[0.16em] uppercase flex items-center gap-2.5 shadow-[0_0_28px_rgba(212,175,55,0.35)] hover:brightness-105 active:scale-[0.99] transition"
                    >
                      <span>CONTINUE ACCESS</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] text-white/55 tracking-wide">
                      Tap CONTINUE ACCESS to explore Crypto Cloud Investments
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
