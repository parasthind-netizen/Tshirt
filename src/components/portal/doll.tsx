import type { Ref } from 'react';

/** The doll that waves people in. Her T-shirt takes the event's accent colour. Decoration only: her words are also real text. `pose` makes her run, run off to the left, or stand and smile. */
export function Doll({ speaking, pose, ref }: { speaking?: boolean; pose?: 'run' | 'left' | 'happy'; ref?: Ref<SVGSVGElement> }) {
  return (
    <svg ref={ref} viewBox="0 0 320 420" aria-hidden="true" data-speaking={speaking || undefined} data-pose={pose} className="doll size-full">
      <defs>
        <radialGradient id="doll-skin" cx="0.4" cy="0.32" r="0.75"><stop offset="0" stopColor="#ffdcbf" /><stop offset="0.55" stopColor="#f0b48b" /><stop offset="1" stopColor="#cf8358" /></radialGradient>
        <linearGradient id="doll-limb" x1="0" x2="1"><stop offset="0" stopColor="#f8cba8" /><stop offset="1" stopColor="#d58d62" /></linearGradient>
        <radialGradient id="doll-hair" cx="0.36" cy="0.2" r="0.85"><stop offset="0" stopColor="#94604a" /><stop offset="0.4" stopColor="#57342a" /><stop offset="1" stopColor="#2b1815" /></radialGradient>
        <radialGradient id="doll-eye" cx="0.5" cy="0.85" r="0.8"><stop offset="0" stopColor="#8a5536" /><stop offset="0.6" stopColor="#321a14" /><stop offset="1" stopColor="#1c0e0c" /></radialGradient>
        <linearGradient id="doll-tee" gradientUnits="userSpaceOnUse" x1="90" y1="225" x2="240" y2="320"><stop offset="0" stopColor="color-mix(in srgb, var(--accent) 55%, white)" /><stop offset="0.5" stopColor="var(--accent)" /><stop offset="1" stopColor="color-mix(in srgb, var(--accent) 70%, var(--bg))" /></linearGradient>
        <linearGradient id="doll-denim" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stopColor="#5c83c0" /><stop offset="1" stopColor="#2c4a7c" /></linearGradient>
        <linearGradient id="doll-shoe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#c9d8e8" /></linearGradient>
        <filter id="doll-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        <clipPath id="doll-face"><ellipse cx="168" cy="146" rx="86" ry="77" /></clipPath>
        <clipPath id="doll-torso"><path d="M127 232Q168 220 209 232L221 316Q168 330 115 316Z" /></clipPath>
      </defs>

      <ellipse cx="168" cy="406" rx="84" ry="9" fill="#000" opacity="0.5" filter="url(#doll-soft)" />

      <g className="doll-body">
        {/* Legs and shoes */}
        {[0, 1].map((i) => (
          <g key={i} transform={i ? 'translate(336 0) scale(-1 1)' : undefined}><g className="doll-leg">
            <rect x="127" y="336" width="27" height="48" fill="url(#doll-limb)" />
            <path d="M126 372Q140 366 155 373L157 397H110Q108 382 126 372Z" fill="url(#doll-shoe)" />
            <path d="M108 395H158V399Q158 405 151 405H115Q108 405 108 399Z" fill="var(--accent)" />
            <path d="M129 381L142 379M126 388L141 386" stroke="#8fa6bf" strokeWidth="2.600" strokeLinecap="round" fill="none" />
          </g></g>
        ))}
        {/* Shorts */}
        <path d="M115 306H221L228 350Q198 359 173 351L168 338L163 351Q138 359 108 350Z" fill="url(#doll-denim)" />
        <path d="M109 344Q138 352 164 345M172 345Q198 352 227 344" stroke="#a9c4ec" strokeWidth="1.600" strokeDasharray="4 3" fill="none" opacity="0.8" />

        {/* Resting arm */}
        <g className="doll-rest">
        <path d="M224 262Q239 280 243 302" stroke="url(#doll-limb)" strokeWidth="25" strokeLinecap="round" fill="none" />
        <circle cx="244" cy="310" r="15.500" fill="url(#doll-skin)" />
        <path d="M192 248Q222 258 234 281" stroke="url(#doll-tee)" strokeWidth="38" strokeLinecap="butt" fill="none" />
        </g>

        {/* T-shirt */}
        <path d="M127 232Q168 220 209 232L221 316Q168 330 115 316Z" fill="url(#doll-tee)" />
        <g clipPath="url(#doll-torso)">
          <ellipse cx="168" cy="221" rx="44" ry="20" fill="var(--bg)" opacity="0.45" filter="url(#doll-soft)" />
          <path d="M112 309Q168 322 224 309" stroke="var(--bg)" strokeOpacity="0.22" strokeWidth="1.800" fill="none" />
        </g>
        <path d="M168 298C142 280 145 259 157 259C163 259 167 264 168 268C169 264 173 259 179 259C191 259 194 280 168 298Z" fill="#fff" />

        {/* Head */}
        <g className="doll-head">
          <g fill="url(#doll-hair)" stroke="color-mix(in srgb, var(--accent) 55%, transparent)" strokeWidth="1.500">
            <circle cx="86" cy="54" r="31" /><circle cx="250" cy="54" r="31" />
            <g fill="var(--accent)" stroke="none"><ellipse cx="102" cy="72" rx="20" ry="8" transform="rotate(-45 102 72)" /><ellipse cx="234" cy="72" rx="20" ry="8" transform="rotate(45 234 72)" /></g>
            <path d="M168 34C232 34 272 82 270 142C270 182 268 210 248 221C238 226 228 222 220 214H116C108 222 98 226 88 221C68 210 66 182 66 142C64 82 104 34 168 34Z" />
          </g>
          <g fill="url(#doll-skin)"><circle cx="82" cy="154" r="14" /><circle cx="254" cy="154" r="14" /><ellipse cx="168" cy="146" rx="86" ry="77" /></g>
          <g clipPath="url(#doll-face)">
            <path d="M76 132C92 104 122 100 148 104C188 108 226 104 262 138L262 60H76Z" fill="#7a3f24" opacity="0.4" filter="url(#doll-soft)" />
            <g fill="#ff7f86" opacity="0.55" filter="url(#doll-soft)"><ellipse cx="111" cy="181" rx="16" ry="10" /><ellipse cx="225" cy="181" rx="16" ry="10" /></g>
          </g>
          {/* Side-swept fringe */}
          <path d="M80 148C70 92 112 46 170 46C228 46 266 92 256 148C250 118 236 100 208 88C190 112 130 122 96 116C87 124 82 135 80 148Z" fill="url(#doll-hair)" />
          <path d="M104 92C118 68 142 59 168 59" stroke="#c99478" strokeWidth="6" strokeLinecap="round" opacity="0.5" fill="none" />
          <g stroke="#4a2a20" strokeWidth="4" strokeLinecap="round" fill="none"><path d="M117 130Q129 122 141 128" /><path d="M195 128Q207 122 219 130" /></g>
          <g className="doll-eyes">
            {[130, 206].map((x) => (
              <g key={x}>
                <ellipse cx={x} cy="157" rx="13" ry="16.500" fill="url(#doll-eye)" />
                <circle cx={x - 4} cy="150.500" r="5" fill="#fff" /><circle cx={x + 5} cy="163" r="2.400" fill="#fff" opacity="0.9" />
              </g>
            ))}
            <path d="M115 150Q113 145 109 143M221 150Q223 145 227 143" stroke="#1c0e0c" strokeWidth="3.500" strokeLinecap="round" fill="none" />
          </g>
          {/* Eyes closed in a smile, shown now and then while she waits */}
          <path className="doll-joy" d="M117 162Q130 143 143 162M193 162Q206 143 219 162" stroke="#1c0e0c" strokeWidth="5.500" strokeLinecap="round" fill="none" />
          <path d="M164.500 173Q168 176 171.500 173" stroke="#b8683f" strokeWidth="3" strokeLinecap="round" fill="none" />
          <g className="doll-mouth">
          <path d="M149 184Q168 189 187 184Q185 207 168 207Q151 207 149 184Z" fill="#8c2f35" />
          <path d="M156 200Q168 192 180 200Q175 207 168 207Q161 207 156 200Z" fill="#ff8d8d" />
          <path d="M152 185.500Q168 189.500 184 185.500L183 190Q168 194 153 190Z" fill="#fff" />
          </g>
        </g>

        {/* Waving arm */}
        <g className="doll-arm">
          <path d="M96 254Q60 250 46 206" stroke="url(#doll-limb)" strokeWidth="25" strokeLinecap="round" fill="none" />
          <g className="doll-hand">
            <g stroke="#f5c39c" strokeWidth="12" strokeLinecap="round"><path d="M33 186L23 170" /><path d="M40 180L35 160" /><path d="M49 180L50 160" /><path d="M57 185L64 168" /><path d="M58 198L71 192" /></g>
            <ellipse cx="45" cy="193" rx="19" ry="18.500" fill="url(#doll-skin)" />
          </g>
          <path d="M142 247Q108 259 82 250" stroke="url(#doll-tee)" strokeWidth="38" fill="none" />
        </g>
      </g>
    </svg>
  );
}
