import React from 'react';
import { WORLD_HOTSPOTS, WorldTab } from './world.ts';

/**
 * Interactive 3D-world room: a girl student at a table with a laptop,
 * animated deepuu sitting on the table beside her. Every object is a
 * hotspot — deepuu opens chat, laptop opens home, left desk opens
 * seating, bookshelf students, fee jar fees, calendar attendance,
 * papers reports, toolbox repairs, notice board studio, door settings.
 * Pure SVG/CSS, parallax drift, reduced-motion handled in index.css.
 */
export function HallWorld({ go, compact = false, occupancy, todayFees }: {
  go?: (t: WorldTab) => void;
  compact?: boolean;
  occupancy?: string;
  todayFees?: string;
}) {
  return (
    <div className={`world-room ${compact ? 'world-room-compact' : ''}`}>
      <svg viewBox="0 0 900 520" className="world-room-svg" role="img"
        aria-label="Radha Study Hall room: a student at a table with a laptop and deepuu beside her">
        <defs>
          <linearGradient id="wr-wall" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#312e81" /><stop offset="45%" stopColor="#155e63" />
            <stop offset="78%" stopColor="#7c2d5e" /><stop offset="100%" stopColor="#92400e" />
          </linearGradient>
          <linearGradient id="wr-floor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8a5a33" /><stop offset="100%" stopColor="#5b3a1e" />
          </linearGradient>
          <linearGradient id="wr-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7dd3fc" /><stop offset="100%" stopColor="#fef3c7" />
          </linearGradient>
          <linearGradient id="wr-desk" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#d99a55" /><stop offset="100%" stopColor="#9a6224" />
          </linearGradient>
          <linearGradient id="wr-kurta" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#14b8a6" /><stop offset="100%" stopColor="#0f766e" />
          </linearGradient>
          <radialGradient id="wr-lamp" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fde68a" stopOpacity=".85" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="wr-deepuu" cx="35%" cy="28%" r="85%">
            <stop offset="0%" stopColor="#ffe9c4" /><stop offset="45%" stopColor="#fbbf24" />
            <stop offset="78%" stopColor="#e07856" /><stop offset="100%" stopColor="#c2410c" />
          </radialGradient>
        </defs>

        {/* room shell: walls + isometric floor */}
        <rect x="0" y="0" width="900" height="380" fill="url(#wr-wall)" />
        <polygon points="0,380 900,380 900,520 0,520" fill="url(#wr-floor)" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <line key={i} x1={i * 180 - 60} y1="380" x2={i * 210 - 120} y2="520" stroke="#00000033" strokeWidth="3" />
        ))}
        <ellipse cx="520" cy="472" rx="300" ry="34" fill="#000" opacity=".22" />
        <ellipse cx="150" cy="478" rx="150" ry="24" fill="#000" opacity=".2" />

        {/* window with sky */}
        <g className="scene-drift-slow">
          <rect x="212" y="42" width="150" height="150" rx="14" fill="url(#wr-sky)" stroke="#fde68a" strokeWidth="7" />
          <circle cx="322" cy="82" r="19" fill="#fbbf24" />
          <ellipse cx="258" cy="92" rx="30" ry="13" fill="#fff" opacity=".9" />
          <ellipse cx="300" cy="140" rx="36" ry="14" fill="#fff" opacity=".75" />
          <line x1="287" y1="42" x2="287" y2="192" stroke="#fde68a" strokeWidth="6" />
        </g>

        {/* bookshelf -> Students */}
        <g>
          <rect x="30" y="46" width="146" height="216" rx="10" fill="#4a2c14" />
          <rect x="40" y="56" width="126" height="196" rx="6" fill="#6b4423" />
          {[0, 1, 2].map((shelf) => (
            <g key={shelf}>
              {[0, 1, 2, 3, 4, 5].map((b) => (
                <rect key={b} x={48 + b * 19} y={70 + shelf * 62} width="14" height="44" rx="3"
                  fill={['#e11d63', '#2563eb', '#f59e0b', '#14a37c', '#8b5cf6', '#fb7185'][(b + shelf) % 6]} />
              ))}
              <rect x="42" y={116 + shelf * 62} width="122" height="7" fill="#4a2c14" />
            </g>
          ))}
        </g>

        {/* notice board -> Studio */}
        <g>
          <rect x="562" y="44" width="132" height="118" rx="10" fill="#7c4a21" />
          <rect x="572" y="54" width="112" height="98" rx="6" fill="#fef3c7" />
          <rect x="584" y="66" width="42" height="34" rx="4" fill="#fda4af" transform="rotate(-4 605 83)" />
          <rect x="634" y="70" width="40" height="30" rx="4" fill="#93c5fd" transform="rotate(3 654 85)" />
          <rect x="596" y="108" width="58" height="34" rx="4" fill="#a7f3d0" transform="rotate(-2 625 125)" />
          <circle cx="605" cy="68" r="4" fill="#e11d48" /><circle cx="654" cy="72" r="4" fill="#2563eb" />
        </g>

        {/* calendar -> Attendance + clock */}
        <g>
          <rect x="722" y="52" width="96" height="118" rx="10" fill="#fff" />
          <rect x="722" y="52" width="96" height="30" rx="10" fill="#14b8a6" />
          {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => (
            <rect key={`${r}-${c}`} x={734 + c * 20} y={94 + r * 22} width="14" height="14" rx="3"
              fill={(r * 4 + c) % 5 === 0 ? '#f59e0b' : '#ccfbf1'} />
          )))}
          <circle cx="482" cy="78" r="30" fill="#fff7ed" stroke="#f59e0b" strokeWidth="6" />
          <line x1="482" y1="78" x2="482" y2="60" stroke="#7c2d12" strokeWidth="4" strokeLinecap="round" />
          <g className="world-clock-hand" style={{ transformOrigin: '482px 78px' }}>
            <line x1="482" y1="78" x2="498" y2="86" stroke="#7c2d12" strokeWidth="4" strokeLinecap="round" />
          </g>
        </g>

        {/* door -> Settings */}
        <g>
          <rect x="824" y="96" width="66" height="272" rx="10" fill="#3b2a63" stroke="#a78bfa" strokeWidth="4" />
          <rect x="838" y="118" width="38" height="92" rx="8" fill="#4c1d95" opacity=".7" />
          <circle cx="838" cy="238" r="6" fill="#fbbf24" />
          <g className="world-gear" style={{ transformOrigin: '857px 158px' }}>
            <circle cx="857" cy="158" r="13" fill="none" stroke="#fde68a" strokeWidth="6" strokeDasharray="6 5" />
          </g>
        </g>

        {/* left desk + chairs -> Seating */}
        <g>
          <polygon points="52,330 238,330 262,366 30,366" fill="url(#wr-desk)" />
          <rect x="52" y="366" width="16" height="92" fill="#7c4a21" />
          <rect x="224" y="366" width="16" height="92" fill="#7c4a21" />
          {[78, 150].map((x, i) => (
            <g key={x}>
              <rect x={x} y="382" width="52" height="14" rx="6" fill={i ? '#fb7185' : '#60a5fa'} />
              <rect x={x + 4} y="396" width="9" height="56" fill="#334155" />
              <rect x={x + 39} y="396" width="9" height="56" fill="#334155" />
              <rect x={x} y="338" width="52" height="46" rx="9" fill={i ? '#be185d' : '#1d4ed8'} opacity=".92" />
            </g>
          ))}
          <rect x="96" y="306" width="54" height="14" rx="4" fill="#8b5cf6" transform="rotate(-5 123 313)" />
          <rect x="104" y="292" width="46" height="13" rx="4" fill="#f59e0b" transform="rotate(3 127 298)" />
        </g>

        {/* girl student at the main table */}
        <g>
          {/* chair */}
          <rect x="452" y="300" width="118" height="130" rx="26" fill="#9d174d" />
          <rect x="466" y="314" width="90" height="102" rx="20" fill="#be185d" />
          {/* body / kurta */}
          <path d="M452 392 Q452 306 512 300 Q572 306 572 392 Z" fill="url(#wr-kurta)" />
          <path d="M470 306 Q512 356 556 308 L566 392 L540 392 Q512 348 484 392 L458 392 Z" fill="#f472b6" opacity=".85" />
          {/* hair + face */}
          <circle cx="512" cy="222" r="58" fill="#2b1a12" />
          <circle cx="512" cy="162" r="22" fill="#2b1a12" />
          <circle cx="512" cy="156" r="9" fill="#f59e0b" />
          <ellipse cx="512" cy="238" rx="44" ry="48" fill="#c98a5e" />
          <path d="M468 232 Q470 184 512 182 Q554 184 556 232 Q540 202 512 200 Q484 202 468 232Z" fill="#2b1a12" />
          <g className="girl-eye"><circle cx="494" cy="240" r="5" fill="#26201c" /><circle cx="496" cy="238" r="1.7" fill="#fff" /></g>
          <g className="girl-eye"><circle cx="530" cy="240" r="5" fill="#26201c" /><circle cx="532" cy="238" r="1.7" fill="#fff" /></g>
          <path d="M486 226 Q494 222 502 226 M522 226 Q530 222 538 226" fill="none" stroke="#2b1a12" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="482" cy="258" rx="8" ry="4.5" fill="#fb7185" opacity=".65" />
          <ellipse cx="542" cy="258" rx="8" ry="4.5" fill="#fb7185" opacity=".65" />
          <path d="M500 262 Q512 272 524 262" fill="none" stroke="#7c2d12" strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="512" cy="218" r="3.4" fill="#e11d48" />
          <circle cx="466" cy="252" r="5" fill="#fbbf24" /><circle cx="558" cy="252" r="5" fill="#fbbf24" />
          {/* arms typing toward laptop */}
          <g className="girl-arm-l" style={{ transformOrigin: '462px 330px' }}>
            <path d="M462 330 Q486 372 508 380" fill="none" stroke="#0f766e" strokeWidth="24" strokeLinecap="round" />
            <circle cx="512" cy="382" r="11" fill="#c98a5e" />
          </g>
          <g className="girl-arm-r" style={{ transformOrigin: '562px 330px' }}>
            <path d="M562 330 Q548 368 536 380" fill="none" stroke="#0f766e" strokeWidth="24" strokeLinecap="round" />
            <circle cx="534" cy="382" r="11" fill="#c98a5e" />
          </g>
        </g>

        {/* main table */}
        <polygon points="330,392 742,392 786,438 292,438" fill="url(#wr-desk)" />
        <polygon points="292,438 786,438 786,458 292,458" fill="#7c4a21" />
        <rect x="330" y="458" width="20" height="52" fill="#5b3a1e" />
        <rect x="724" y="458" width="20" height="52" fill="#5b3a1e" />

        {/* report papers on table -> Reports */}
        <g transform="rotate(-6 372 408)">
          <rect x="332" y="384" width="82" height="52" rx="5" fill="#fff" />
          <rect x="342" y="394" width="56" height="7" rx="3" fill="#6366f1" />
          <rect x="342" y="407" width="62" height="5" rx="2" fill="#c7d2fe" />
          <rect x="342" y="417" width="48" height="5" rx="2" fill="#c7d2fe" />
        </g>

        {/* laptop -> Home */}
        <g>
          <rect x="448" y="300" width="132" height="92" rx="10" fill="#1e293b" />
          <rect x="457" y="309" width="114" height="74" rx="6" fill="#0ea5e9" />
          <rect x="457" y="309" width="114" height="74" rx="6" fill="url(#wr-sky)" opacity=".55" />
          <circle cx="514" cy="338" r="17" fill="#fff" opacity=".92" />
          <path d="M502 338 l8 8 l16 -16" fill="none" stroke="#14a37c" strokeWidth="5" strokeLinecap="round" />
          <rect x="482" y="362" width="64" height="8" rx="4" fill="#fff" opacity=".85" />
          <polygon points="438,392 590,392 606,408 422,408" fill="#334155" />
          <polygon points="452,396 576,396 584,404 444,404" fill="#475569" />
        </g>

        {/* deepuu on the table -> Chat */}
        <g className="world-deepuu">
          <ellipse cx="640" cy="396" rx="42" ry="9" fill="#000" opacity=".25" />
          <path d="M606 344 Q592 338 590 324" fill="none" stroke="#c2410c" strokeWidth="8" strokeLinecap="round" />
          <g className="avatar-arm-wave" style={{ transformOrigin: '674px 344px' }}>
            <path d="M674 344 Q690 336 692 320" fill="none" stroke="#c2410c" strokeWidth="8" strokeLinecap="round" />
            <circle cx="693" cy="317" r="6" fill="#e07856" />
          </g>
          <circle cx="640" cy="330" r="42" fill="url(#wr-deepuu)" />
          <ellipse cx="624" cy="312" rx="16" ry="9" fill="#fff" opacity=".4" transform="rotate(-24 624 312)" />
          <g className="sprout-wiggle" style={{ transformOrigin: '640px 290px' }}>
            <path d="M640 290 C634 280,622 280,618 284 C623 292,634 294,640 290Z" fill="#14a37c" />
            <path d="M642 290 C646 279,658 278,662 282 C657 290,648 292,642 290Z" fill="#0e7a5f" />
          </g>
          <g className="girl-eye"><circle cx="626" cy="328" r="5.4" fill="#26201c" /><circle cx="628" cy="326" r="1.8" fill="#fff" /></g>
          <g className="girl-eye"><circle cx="654" cy="328" r="5.4" fill="#26201c" /><circle cx="656" cy="326" r="1.8" fill="#fff" /></g>
          <ellipse cx="616" cy="342" rx="7" ry="4" fill="#f472b6" opacity=".7" />
          <ellipse cx="664" cy="342" rx="7" ry="4" fill="#f472b6" opacity=".7" />
          <path d="M630 340 Q640 350 650 340" fill="none" stroke="#7c2d12" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M612 362 Q626 354 640 362 Q654 354 668 362 L668 378 Q654 370 640 378 Q626 370 612 378Z" fill="#0b3d2e" />
          <path d="M640 362 L640 378" stroke="#fdf3e0" strokeWidth="2.4" />
          <path className="sparkle-pop" d="M686 296 l2.4 6 6 2.4 -6 2.4 L686 313 l-2.4 -6 -6 -2.4 6 -2.4Z" fill="#f59e0b" />
          <path className="sparkle-pop" style={{ animationDelay: '.7s' }} d="M596 300 l2 5 5 2 -5 2 L596 314 l-2 -5 -5 -2 5 -2Z" fill="#f472b6" />
        </g>

        {/* fee jar -> Fees */}
        <g>
          <ellipse cx="736" cy="398" rx="34" ry="8" fill="#000" opacity=".25" />
          <path d="M706 330 h60 l-6 62 q-24 10 -48 0 Z" fill="#bae6fd" opacity=".75" stroke="#e0f2fe" strokeWidth="3" />
          <circle cx="724" cy="374" r="13" fill="#fbbf24" stroke="#d97706" strokeWidth="3" />
          <circle cx="748" cy="380" r="11" fill="#f59e0b" stroke="#b45309" strokeWidth="3" />
          <circle cx="736" cy="356" r="10" fill="#fde68a" stroke="#d97706" strokeWidth="3" />
          <text x="724" y="380" textAnchor="middle" fontSize="15" fontWeight="800" fill="#92400e">₹</text>
          <rect x="702" y="318" width="68" height="14" rx="6" fill="#b45309" />
        </g>

        {/* lamp glow + plant + toolbox */}
        <circle cx="410" cy="120" r="105" fill="url(#wr-lamp)" className="world-lamp-glow" />
        <g>
          <path d="M410 18 v52" stroke="#fde68a" strokeWidth="4" />
          <path d="M378 102 L410 64 L442 102Z" fill="#1e1b4b" stroke="#fde68a" strokeWidth="3" />
          <circle cx="410" cy="108" r="10" fill="#fbbf24" />
        </g>
        <g className="scene-drift">
          <path d="M282 470 h52 l-8 42 h-36Z" fill="#c2410c" />
          <path d="M308 470 C290 430 262 424 248 436 C268 452 296 458 308 470Z" fill="#14a37c" />
          <path d="M308 470 C316 428 344 416 360 428 C344 448 322 458 308 470Z" fill="#0e7a5f" />
          <path d="M308 470 C306 434 292 414 278 410 C282 438 294 458 308 470Z" fill="#34d399" />
        </g>
        <g>
          <rect x="778" y="404" width="104" height="58" rx="12" fill="#ea580c" />
          <rect x="778" y="428" width="104" height="10" fill="#9a3412" />
          <path d="M806 404 q24 -26 48 0" fill="none" stroke="#7c2d12" strokeWidth="8" />
          <rect x="818" y="422" width="24" height="18" rx="4" fill="#fbbf24" />
        </g>

        {/* floating books / sparkles */}
        <g className="scene-drift">
          <rect x="392" y="196" width="34" height="46" rx="5" fill="#8b5cf6" transform="rotate(-14 409 219)" />
          <rect x="700" y="210" width="30" height="42" rx="5" fill="#e11d63" transform="rotate(12 715 231)" />
        </g>
        <path className="sparkle-pop" d="M210 250 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3Z" fill="#fde68a" />
        <path className="sparkle-pop" style={{ animationDelay: '.9s' }} d="M756 286 l2.6 7 7 2.6 -7 2.6 -2.6 7 -2.6 -7 -7 -2.6 7 -2.6Z" fill="#f9a8d4" />
      </svg>

      {/* clickable hotspots */}
      {go && WORLD_HOTSPOTS.map((h) => (
        <button key={h.id} type="button" className={`world-hotspot ${h.primary ? 'world-hotspot-primary' : ''}`}
          style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }}
          aria-label={h.hint} title={h.hint} onClick={() => go(h.tab)}>
          <span className="world-hotspot-ring" aria-hidden />
          <span className="world-hotspot-label">{h.label}</span>
        </button>
      ))}

      {(occupancy || todayFees) && (
        <div className="world-room-stats" aria-label="Live hall numbers">
          {occupancy && <span>{occupancy}</span>}
          {todayFees && <span>{todayFees}</span>}
        </div>
      )}
    </div>
  );
}
