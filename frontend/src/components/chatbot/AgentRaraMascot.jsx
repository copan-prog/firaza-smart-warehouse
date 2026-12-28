import { useEffect, useId, useRef } from 'react';

const MAX_CURSOR_DISTANCE_PX = 220;
const FACE_SHIFT_PX = 2.5;
const EXPRESSION_SHIFT_PX = 4;
const EYE_SHIFT_PX = 3;

export default function AgentRaraMascot({
  className = 'w-full h-full',
  trackCursor = true,
}) {
  const containerRef = useRef(null);
  const faceRef = useRef(null);
  const exprRef = useRef(null);
  const eyesRef = useRef(null);
  const clipId = useId();

  useEffect(() => {
    if (!trackCursor) return undefined;

    let rafId = null;

    const handleMouseMove = (event) => {
      if (rafId) window.cancelAnimationFrame(rafId);

      rafId = window.requestAnimationFrame(() => {
        const container = containerRef.current;
        if (!container) return;

        const rect = container.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        const dx = event.clientX - centerX;
        const dy = event.clientY - centerY;
        const angle = Math.atan2(dy, dx);
        const distance = Math.min(Math.hypot(dx, dy) / MAX_CURSOR_DISTANCE_PX, 1);

        const faceX = Math.cos(angle) * distance * FACE_SHIFT_PX;
        const faceY = Math.sin(angle) * distance * FACE_SHIFT_PX;
        const exprX = Math.cos(angle) * distance * EXPRESSION_SHIFT_PX;
        const exprY = Math.sin(angle) * distance * EXPRESSION_SHIFT_PX;
        const eyeX = Math.cos(angle) * distance * EYE_SHIFT_PX;
        const eyeY = Math.sin(angle) * distance * EYE_SHIFT_PX;

        if (faceRef.current) {
          faceRef.current.style.transform = `translate(${faceX}px, ${faceY}px)`;
        }
        if (exprRef.current) {
          exprRef.current.style.transform = `translate(${exprX}px, ${exprY}px)`;
        }
        if (eyesRef.current) {
          eyesRef.current.style.transform = `translate(${eyeX}px, ${eyeY}px)`;
        }
      });
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackCursor]);

  return (
    <div ref={containerRef} className={className}>
      <svg
        viewBox="0 0 200 200"
        className="block h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x="44" y="64" width="112" height="96" rx="18" />
          </clipPath>
        </defs>

        <circle
          cx="100"
          cy="100"
          r="95"
          fill="#F89B8C"
          stroke="#F08A7B"
          strokeWidth="5"
        />

        <g ref={faceRef} className={trackCursor ? 'rara-smooth' : undefined}>
          <rect x="44" y="64" width="112" height="96" rx="18" fill="#FFF8E7" />

          <g clipPath={`url(#${clipId})`}>
            <path
              d="M44 146 Q100 158 156 144 L156 164 L44 164 Z"
              fill="#F6DFC3"
              opacity="0.7"
            />
            <path
              d="M144 64 L160 64 L160 160 L146 160 Z"
              fill="#F6DFC3"
              opacity="0.55"
            />
          </g>

          <rect
            x="44"
            y="64"
            width="112"
            height="96"
            rx="18"
            fill="none"
            stroke="#3D2620"
            strokeWidth="4.5"
          />

          <g transform="translate(100, 62)">
            <path
              d="M-6,4 L-26,24 L-15,18 L-10,27 L-1,8 Z"
              fill="#FFA494"
              stroke="#3D2620"
              strokeWidth="3.8"
              strokeLinejoin="round"
            />
            <path
              d="M6,4 L26,24 L15,18 L10,27 L1,8 Z"
              fill="#FFA494"
              stroke="#3D2620"
              strokeWidth="3.8"
              strokeLinejoin="round"
            />
            <path
              d="M-5,2 C-15,0 -25,5 -27,11 C-19,11 -11,8 -3,5 Z"
              fill="#F4C16B"
              stroke="#3D2620"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <path
              d="M5,2 C15,0 25,5 27,11 C19,11 11,8 3,5 Z"
              fill="#F4C16B"
              stroke="#3D2620"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <path
              d="M-4,-2 C-18,-26 -42,-19 -38,2 C-35,14 -16,10 -4,3 Z"
              fill="#FFA494"
              stroke="#3D2620"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <path
              d="M4,-2 C18,-26 42,-19 38,2 C35,14 16,10 4,3 Z"
              fill="#FFA494"
              stroke="#3D2620"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <rect
              x="-9"
              y="-8"
              width="18"
              height="16"
              rx="6"
              fill="#FF8C7A"
              stroke="#3D2620"
              strokeWidth="4"
            />
          </g>

          <g ref={exprRef} className={trackCursor ? 'rara-smooth' : undefined}>
            <path
              d="M65,94 Q75,86 85,93"
              fill="none"
              stroke="#4A2E26"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <path
              d="M115,93 Q125,86 135,94"
              fill="none"
              stroke="#4A2E26"
              strokeWidth="4.5"
              strokeLinecap="round"
            />

            <g ref={eyesRef} className={trackCursor ? 'rara-smooth' : undefined}>
              <g className="rara-blink">
                <circle cx="75" cy="112" r="11" fill="#3D2620" />
                <circle cx="71" cy="108" r="3.8" fill="#FFFFFF" />
                <circle cx="79" cy="116" r="1.7" fill="#FFFFFF" />
              </g>
              <g className="rara-blink">
                <circle cx="125" cy="112" r="11" fill="#3D2620" />
                <circle cx="121" cy="108" r="3.8" fill="#FFFFFF" />
                <circle cx="129" cy="116" r="1.7" fill="#FFFFFF" />
              </g>
            </g>

            <ellipse
              cx="61"
              cy="128"
              rx="9.5"
              ry="4.8"
              fill="#F8A196"
              opacity="0.85"
            />
            <ellipse
              cx="139"
              cy="128"
              rx="9.5"
              ry="4.8"
              fill="#F8A196"
              opacity="0.85"
            />

            <path
              d="M84,130 Q100,146 116,130"
              fill="none"
              stroke="#B55B4C"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}

