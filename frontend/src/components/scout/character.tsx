"use client";

/**
 * Scout, drawn as a kawaii compass kitty: a round brass face with cat ears and whiskers, big glossy eyes, pink
 * cheeks, and the compass needle curled behind as a tail that swings with the mood. Original artwork, inline SVG,
 * themed from CSS tokens.
 *
 * At rest the kitty only breathes and blinks. Everything else (bob, paw wave, tail swing) is triggered, and all of
 * it stops under prefers-reduced-motion.
 */
import { motion, useReducedMotion } from "motion/react";
import * as React from "react";

export type Mood = "happy" | "excited" | "thinking" | "surprised" | "sleepy" | "laughing";

const EASE = [0.4, 0, 0.2, 1] as const;
const INK = "var(--scout-face-ink)";

function Eyes({ mood, blink }: { mood: Mood; blink: boolean }) {
  if (mood === "sleepy" || blink) {
    // Closed, relaxed lids.
    return (
      <g stroke={INK} strokeWidth={4} strokeLinecap="round" fill="none">
        <path d="M61 112 q11 8 22 0" />
        <path d="M117 112 q11 8 22 0" />
      </g>
    );
  }
  if (mood === "excited" || mood === "laughing") {
    // Happy ^ ^ arcs.
    return (
      <g stroke={INK} strokeWidth={4} strokeLinecap="round" fill="none">
        <path d="M61 116 q11 -14 22 0" />
        <path d="M117 116 q11 -14 22 0" />
      </g>
    );
  }
  const grow = mood === "surprised" ? 1.15 : 1;
  const dx = mood === "thinking" ? 3 : 0;
  const dy = mood === "thinking" ? -4 : 0;
  return (
    <g transform={`translate(${dx} ${dy})`}>
      {[72, 128].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy={112} rx={13 * grow} ry={15 * grow} fill={INK} />
          <circle cx={cx + 5} cy={106} r={5} fill="#ffffff" />
          <circle cx={cx - 4} cy={118} r={2.4} fill="#ffffff" />
        </g>
      ))}
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  const line = { stroke: INK, strokeWidth: 3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (mood) {
    case "excited":
      return <path d="M88 126 q12 18 24 0 Z" fill="#8c2f35" {...line} />;
    case "laughing":
      return <path d="M85 125 q15 22 30 0 Z" fill="#8c2f35" {...line} />;
    case "thinking":
      return <path d="M94 132 q6 -3 12 0" fill="none" {...line} />;
    case "surprised":
      return <ellipse cx={100} cy={133} rx={5} ry={6} fill={INK} />;
    case "sleepy":
      return <ellipse cx={100} cy={131} rx={4} ry={3.5} fill={INK} />;
    default:
      // The little cat "w".
      return <path d="M90 128 q5 6 10 0 q5 6 10 0" fill="none" {...line} />;
  }
}

function Sparkle({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 -11 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z"
      fill="var(--scout-sparkle)"
    />
  );
}

/** Tail angle by mood: a calm curl at rest, a happy flick when excited, a droop when sleepy. */
const TAIL: Record<Mood, number> = { happy: 0, excited: -16, thinking: 10, surprised: -24, sleepy: 22, laughing: -12 };

export function ScoutCharacter({
  mood = "happy", waving = false, bobbing = false, size = 64, className,
}: { mood?: Mood; waving?: boolean; bobbing?: boolean; size?: number; className?: string }) {
  const reduce = useReducedMotion();
  const [blink, setBlink] = React.useState(false);

  React.useEffect(() => {
    if (reduce || mood === "sleepy") return;
    let t: ReturnType<typeof setTimeout>;
    const loop = () => {
      t = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 140);
        loop();
      }, 2800 + Math.random() * 3200);
    };
    loop();
    return () => clearTimeout(t);
  }, [reduce, mood]);

  const breathe = reduce ? {} : { scaleY: [1, 1.025, 1], scaleX: [1, 0.99, 1] };
  const bob = !reduce && (bobbing || mood === "excited") ? { y: [0, -9, 0] } : { y: 0 };
  const cheeks = mood !== "thinking" && mood !== "sleepy";

  // The 200 x 219 box keeps the old 84 x 92 proportions, so callers sizing by width are unaffected.
  return (
    <motion.svg
      viewBox="0 0 200 219"
      width={size}
      height={size * (92 / 84)}
      className={className}
      aria-hidden
      animate={bob}
      transition={{ duration: mood === "excited" ? 0.5 : 1.6, repeat: bob.y && Array.isArray(bob.y) ? Infinity : 0, ease: "easeInOut" }}
      style={{ overflow: "visible" }}
    >
      <g transform="translate(0 16)">
        {/* Shadow */}
        <ellipse cx={100} cy={190} rx={54} ry={7} fill="var(--scout-shadow)" />

        <motion.g
          style={{ originX: "100px", originY: "186px" }}
          animate={breathe}
          transition={{ duration: mood === "sleepy" ? 4.5 : 3.4, repeat: Infinity, ease: "easeInOut" }}
        >
          {/* Compass-needle tail */}
          <motion.g
            style={{ originX: "164px", originY: "160px" }}
            animate={{ rotate: reduce ? 0 : TAIL[mood] }}
            transition={{ type: "spring", stiffness: 120, damping: 9 }}
          >
            <path d="M164 160 Q192 152 186 122" stroke="var(--scout-tail)" strokeWidth={8} strokeLinecap="round" fill="none" />
            <circle cx={186} cy={120} r={6} fill="var(--scout-tail-tip)" />
          </motion.g>

          {/* Ears */}
          <path d="M42 80 L46 26 L88 54 Z" fill="var(--scout-fur)" stroke="var(--scout-fur)" strokeWidth={8} strokeLinejoin="round" />
          <path d="M52 66 L54 42 L74 55 Z" fill="var(--scout-ear)" stroke="var(--scout-ear)" strokeWidth={3} strokeLinejoin="round" />
          <path d="M158 80 L154 26 L112 54 Z" fill="var(--scout-fur)" stroke="var(--scout-fur)" strokeWidth={8} strokeLinejoin="round" />
          <path d="M148 66 L146 42 L126 55 Z" fill="var(--scout-ear)" stroke="var(--scout-ear)" strokeWidth={3} strokeLinejoin="round" />

          {/* Feet */}
          <ellipse cx={78} cy={178} rx={15} ry={8} fill="var(--scout-fur-shade)" />
          <ellipse cx={122} cy={178} rx={15} ry={8} fill="var(--scout-fur-shade)" />

          {/* Head and body: brass rim, cream face, glint */}
          <circle cx={100} cy={114} r={70} fill="var(--scout-fur)" />
          <circle cx={100} cy={116} r={58} fill="var(--scout-face)" />
          <path d="M52 78 Q70 58 100 56" stroke="var(--scout-glint)" strokeWidth={5} strokeLinecap="round" fill="none" opacity={0.55} />

          {/* Whiskers */}
          <path
            d="M30 118 l-18 -5 M30 128 l-18 4 M170 118 l18 -5 M170 128 l18 4"
            stroke={INK}
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.7}
          />

          {/* Paw: waves hello */}
          <motion.ellipse
            cx={40}
            cy={158}
            rx={13}
            ry={11}
            fill="var(--scout-fur-shade)"
            style={{ originX: "52px", originY: "150px" }}
            animate={waving && !reduce ? { rotate: [0, 40, 10, 40, 10, 0], y: [0, -28, -28, -28, -28, 0] } : { rotate: 0, y: 0 }}
            transition={{ duration: 1.5, ease: EASE }}
          />

          {cheeks && (
            <g fill="var(--scout-blush)" opacity={0.8}>
              <ellipse cx={56} cy={134} rx={10} ry={6} />
              <ellipse cx={144} cy={134} rx={10} ry={6} />
            </g>
          )}
          <Eyes mood={mood} blink={blink} />
          <Mouth mood={mood} />

          {(mood === "excited" || mood === "laughing") && (
            <>
              <Sparkle x={20} y={60} s={1} />
              <Sparkle x={180} y={58} s={0.8} />
            </>
          )}
          {mood === "thinking" && (
            <text x={162} y={36} fontSize={30} fontWeight={700} fill="var(--scout-tail-tip)">?</text>
          )}
        </motion.g>
      </g>

      {mood === "sleepy" && !reduce && (
        <motion.text
          x={160} y={40} fontSize={26} fontWeight={700} fill="var(--scout-zzz)"
          animate={{ opacity: [0, 1, 0], y: [44, 24, 6] }}
          transition={{ duration: 2.6, repeat: Infinity }}
        >
          z
        </motion.text>
      )}
    </motion.svg>
  );
}
