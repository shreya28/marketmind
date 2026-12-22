"use client";

/**
 * Scout, drawn as a small compass: a brass-ringed dial for a body, a face on the glass, and the compass needle
 * standing up as an antenna that swings with his mood. Original artwork, inline SVG, themed from CSS tokens.
 *
 * At rest he only breathes and blinks. Everything else (bob, wave, needle spin) is triggered, and all of it stops
 * under prefers-reduced-motion.
 */
import { motion, useReducedMotion } from "motion/react";
import * as React from "react";

export type Mood = "happy" | "excited" | "thinking" | "surprised" | "sleepy" | "laughing";

const EASE = [0.4, 0, 0.2, 1] as const;

function Eyes({ mood, blink }: { mood: Mood; blink: boolean }) {
  const ink = "var(--scout-face-ink)";
  if (mood === "sleepy" || blink) {
    return (
      <g stroke={ink} strokeWidth={2.6} strokeLinecap="round" fill="none">
        <path d="M29 47 q4 3 8 0" />
        <path d="M47 47 q4 3 8 0" />
      </g>
    );
  }
  if (mood === "laughing" || mood === "happy") {
    // Upturned crescents.
    return (
      <g stroke={ink} strokeWidth={2.8} strokeLinecap="round" fill="none">
        <path d={mood === "laughing" ? "M29 48 q4 -6 8 0" : "M29.5 47.5 q3.5 -5 7 0"} />
        <path d={mood === "laughing" ? "M47 48 q4 -6 8 0" : "M47.5 47.5 q3.5 -5 7 0"} />
      </g>
    );
  }
  const r = mood === "surprised" ? 4.2 : mood === "excited" ? 3.8 : 3.4;
  const dx = mood === "thinking" ? 1.6 : 0;
  const dy = mood === "thinking" ? -1.6 : 0;
  return (
    <g fill={ink}>
      <circle cx={33 + dx} cy={46 + dy} r={r} />
      <circle cx={51 + dx} cy={46 + dy} r={r} />
      <circle cx={34.2 + dx} cy={44.6 + dy} r={1.1} fill="var(--scout-glass)" />
      <circle cx={52.2 + dx} cy={44.6 + dy} r={1.1} fill="var(--scout-glass)" />
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  const ink = "var(--scout-face-ink)";
  switch (mood) {
    case "surprised":
      return <ellipse cx={42} cy={57} rx={2.6} ry={3.2} fill={ink} />;
    case "laughing":
      return <path d="M35 54 q7 9 14 0 z" fill={ink} />;
    case "excited":
      return <path d="M36 54.5 q6 6 12 0" stroke={ink} strokeWidth={2.4} strokeLinecap="round" fill="none" />;
    case "thinking":
      return <path d="M38 57 h8" stroke={ink} strokeWidth={2.2} strokeLinecap="round" />;
    case "sleepy":
      return <ellipse cx={42} cy={57} rx={1.8} ry={1.4} fill={ink} />;
    default:
      return <path d="M37.5 55 q4.5 4 9 0" stroke={ink} strokeWidth={2.3} strokeLinecap="round" fill="none" />;
  }
}

/** Needle angle by mood: points north when calm, swings when he's thinking or excited. */
const NEEDLE: Record<Mood, number> = { happy: 0, excited: 14, thinking: -22, surprised: 0, sleepy: 38, laughing: 8 };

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
  const bob = !reduce && (bobbing || mood === "excited") ? { y: [0, -4, 0] } : { y: 0 };

  return (
    <motion.svg
      viewBox="0 0 84 92"
      width={size}
      height={size * (92 / 84)}
      className={className}
      aria-hidden
      animate={bob}
      transition={{ duration: mood === "excited" ? 0.5 : 1.6, repeat: bob.y && Array.isArray(bob.y) ? Infinity : 0, ease: "easeInOut" }}
      style={{ overflow: "visible" }}
    >
      {/* Shadow */}
      <ellipse cx={42} cy={88} rx={20} ry={3} fill="var(--scout-shadow)" />

      <motion.g
        style={{ originX: "42px", originY: "84px" }}
        animate={breathe}
        transition={{ duration: mood === "sleepy" ? 4.5 : 3.4, repeat: Infinity, ease: "easeInOut" }}
      >
        {/* Needle antenna */}
        <motion.g
          style={{ originX: "42px", originY: "22px" }}
          animate={{ rotate: reduce ? 0 : NEEDLE[mood] }}
          transition={{ type: "spring", stiffness: 120, damping: 9 }}
        >
          <path d="M42 4 L46 20 L38 20 Z" fill="var(--scout-needle)" />
          <path d="M38 20 L46 20 L42 26 Z" fill="var(--scout-needle-tail)" />
          <circle cx={42} cy={4} r={2.4} fill="var(--scout-needle)" />
        </motion.g>

        {/* Left arm (static) */}
        <path d="M14 58 q-7 4 -6 11" stroke="var(--scout-ring)" strokeWidth={4.5} strokeLinecap="round" fill="none" />
        {/* Right arm (waves) */}
        <motion.path
          d="M70 58 q7 4 6 11"
          stroke="var(--scout-ring)"
          strokeWidth={4.5}
          strokeLinecap="round"
          fill="none"
          style={{ originX: "70px", originY: "58px" }}
          animate={waving && !reduce ? { rotate: [0, -150, -120, -150, -120, 0] } : { rotate: 0 }}
          transition={{ duration: 1.5, ease: EASE }}
        />

        {/* Body: brass bezel, dial ring with ticks, glass face */}
        <circle cx={42} cy={52} r={31} fill="var(--scout-ring)" />
        <circle cx={42} cy={52} r={27} fill="var(--scout-dial)" />
        <g stroke="var(--scout-tick)" strokeWidth={1.6} strokeLinecap="round">
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (i * Math.PI) / 6;
            const long = i % 3 === 0;
            const r1 = long ? 21.5 : 23.5;
            return <line key={i} x1={42 + Math.sin(a) * r1} y1={52 - Math.cos(a) * r1} x2={42 + Math.sin(a) * 25.5} y2={52 - Math.cos(a) * 25.5} />;
          })}
        </g>
        <circle cx={42} cy={52} r={19.5} fill="var(--scout-glass)" />
        {/* Glint */}
        <path d="M28 42 a16 16 0 0 1 10 -8" stroke="var(--scout-glint)" strokeWidth={2.4} strokeLinecap="round" fill="none" />

        {/* Cheeks */}
        {(mood === "happy" || mood === "laughing" || mood === "excited") && (
          <g fill="var(--scout-cheek)">
            <ellipse cx={27.5} cy={53} rx={3} ry={1.9} />
            <ellipse cx={56.5} cy={53} rx={3} ry={1.9} />
          </g>
        )}
        <Eyes mood={mood} blink={blink} />
        <Mouth mood={mood} />

        {/* Feet */}
        <rect x={30} y={81} width={8} height={5} rx={2.5} fill="var(--scout-ring)" />
        <rect x={46} y={81} width={8} height={5} rx={2.5} fill="var(--scout-ring)" />
      </motion.g>

      {mood === "sleepy" && !reduce && (
        <motion.text
          x={66} y={20} fontSize={11} fontWeight={600} fill="var(--scout-zzz)"
          animate={{ opacity: [0, 1, 0], y: [22, 12, 4] }}
          transition={{ duration: 2.6, repeat: Infinity }}
        >
          z
        </motion.text>
      )}
    </motion.svg>
  );
}
