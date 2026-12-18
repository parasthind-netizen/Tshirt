import type { Ref } from 'react';

const DOOR = 'M124 262V196C124 178 135 168 150 168C165 168 176 178 176 196V262Z';

/** The doll's little house. `door` marks the doorway she comes out of; its leaf swings open under [data-act='door'] and later. */
export function House({ door, className = '' }: { door: Ref<SVGPathElement>; className?: string }) {
  return (
    <svg viewBox="0 0 300 290" aria-hidden="true" className={`house ${className}`}>
      <defs>
        <linearGradient id="house-wall" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#fff6e6" /><stop offset="1" stopColor="#eec79c" /></linearGradient>
        <linearGradient id="house-roof" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0" stopColor="#ffa3a3" /><stop offset="1" stopColor="#c94a63" /></linearGradient>
        <linearGradient id="house-door" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="color-mix(in srgb, var(--accent) 72%, var(--bg))" /><stop offset="1" stopColor="color-mix(in srgb, var(--accent) 38%, var(--bg))" /></linearGradient>
        <radialGradient id="house-light" cx="0.5" cy="0.7" r="0.8"><stop offset="0" stopColor="#fffbe0" /><stop offset="1" stopColor="#ffc861" /></radialGradient>
        <radialGradient id="house-glow"><stop offset="0" stopColor="#ffd98a" stopOpacity="0.55" /><stop offset="1" stopColor="#ffd98a" stopOpacity="0" /></radialGradient>
        <linearGradient id="house-hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3f8f78" /><stop offset="1" stopColor="#1c4a52" /></linearGradient>
        <radialGradient id="house-bush" cx="0.4" cy="0.25" r="0.9"><stop offset="0" stopColor="#7fd0a4" /><stop offset="1" stopColor="#24665a" /></radialGradient>
      </defs>
      <ellipse cx="150" cy="190" rx="190" ry="150" fill="url(#house-glow)" />
      <ellipse cx="150" cy="270" rx="146" ry="18" fill="url(#house-hill)" />

      {/* Hearts instead of smoke */}
      <g fill="#ff9fb0">
        {[0, 1, 2].map((i) => <path key={i} className="house-heart" style={{ animationDelay: `${i * -1.3}s` }} d="M219 36C207 28 209 18 214.500 18C217 18 218.600 20 219 22C219.400 20 221 18 223.500 18C229 18 231 28 219 36Z" />)}
      </g>
      <path d="M207 52H231V104H207Z" fill="#c98f63" /><rect x="202" y="44" width="34" height="11" rx="4" fill="#e8b285" />

      <path d="M58 118H242V256Q242 264 234 264H66Q58 264 58 256Z" fill="url(#house-wall)" />
      <path d="M58 128H242V142Q150 152 58 142Z" fill="#8a4a35" opacity="0.28" />
      <path d="M142 38Q150 30 158 38L272 126Q282 140 264 142H36Q18 140 28 126Z" fill="url(#house-roof)" />
      <path d="M70 108Q82 118 94 108Q106 118 118 108Q130 118 142 108Q154 118 166 108Q178 118 190 108Q202 118 214 108Q222 115 230 110M100 82Q112 92 124 82Q136 92 148 82Q160 92 172 82Q184 92 196 84" stroke="#8f2d46" strokeOpacity="0.4" strokeWidth="3" strokeLinecap="round" fill="none" />

      {/* Windows */}
      {[92, 208].map((x) => (
        <g key={x}>
          <circle cx={x} cy="194" r="21" fill="#b9774d" />
          <circle className="house-window" cx={x} cy="194" r="16.500" fill="url(#house-light)" />
          <path d={`M${x} 177V211M${x - 17} 194H${x + 17}`} stroke="#b9774d" strokeWidth="3.500" />
          <path d={`M${x - 20} 222H${x + 20}V228Q${x + 20} 232 ${x + 16} 232H${x - 16}Q${x - 20} 232 ${x - 20} 228Z`} fill="#b9774d" />
          <g fill="#ff8fa3"><circle cx={x - 12} cy="219" r="5" /><circle cx={x + 12} cy="219" r="5" /></g><circle cx={x} cy="217" r="5.500" fill="#fff" />
        </g>
      ))}

      {/* Doorway, then the door in front of it */}
      <path d="M117 264V196C117 174 131 161 150 161C169 161 183 174 183 196V264Z" fill="#b9774d" />
      <path ref={door} d={DOOR} fill="url(#house-light)" />
      <g className="house-door">
        <path d={DOOR} fill="url(#house-door)" />
        <path d="M150 208C141 202 143 194 147 194C148.800 194 149.700 195.500 150 197C150.300 195.500 151.200 194 153 194C157 194 159 202 150 208Z" fill="#fff" />
        <circle cx="168" cy="222" r="3.800" fill="#ffe08a" />
      </g>
      <path d="M112 262H188V268Q188 272 184 272H116Q112 272 112 268Z" fill="#d9a679" />

      <g fill="url(#house-bush)"><circle cx="38" cy="252" r="20" /><circle cx="62" cy="260" r="15" /><circle cx="262" cy="252" r="20" /><circle cx="238" cy="260" r="15" /></g>
      <g fill="#ffe08a"><circle cx="32" cy="246" r="2.600" /><circle cx="46" cy="256" r="2.600" /><circle cx="258" cy="244" r="2.600" /><circle cx="270" cy="257" r="2.600" /></g>
    </svg>
  );
}
