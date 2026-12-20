import React, { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { getThemeMeta, type CinemaThemeId, type GraphicsQuality } from '@shared/index';
import { CinemaEnvironment3D } from './CinemaEnvironment3D';
import { isWebGLAvailable, WebGLErrorBoundary } from './WebGLErrorBoundary';

interface CinemaBackdropProps {
  themeId: CinemaThemeId;
  quality?: GraphicsQuality;
  reducedMotion?: boolean;
  interactiveParallax?: boolean;
  showScreen?: boolean;
  screenLabel?: string;
  className?: string;
}

const CssFallbackBackdrop: React.FC<{ themeId: CinemaThemeId }> = ({ themeId }) => {
  const theme = getThemeMeta(themeId);
  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: theme.bgHex }}
      aria-hidden="true"
    >
      <div
        className="ambient-pulse absolute -top-24 left-1/2 h-[560px] w-[960px] -translate-x-1/2 rounded-full blur-[120px]"
        style={{
          background: `radial-gradient(circle, ${theme.accentHex}55 0%, ${theme.secondaryHex}28 45%, transparent 72%)`,
        }}
      />
      <div
        className="absolute bottom-0 inset-x-0 h-56"
        style={{
          background: `linear-gradient(to top, ${theme.bgHex} 0%, transparent 100%)`,
        }}
      />
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 25%, rgba(255,255,255,0.12) 1px, transparent 1px), radial-gradient(circle at 80% 40%, rgba(255,255,255,0.09) 1px, transparent 1px)',
          backgroundSize: '96px 96px, 140px 140px',
        }}
      />
    </div>
  );
};

const CinemaBackdropInner: React.FC<CinemaBackdropProps> = ({
  themeId,
  quality = 'balanced',
  reducedMotion = false,
  interactiveParallax = true,
  showScreen = true,
  screenLabel = 'CINORA',
  className = '',
}) => {
  const webglOk = useMemo(() => isWebGLAvailable(), []);
  const shouldUse3D = webglOk && quality !== 'lite';

  if (!shouldUse3D) {
    return (
      <div className={`relative w-full h-full ${className}`}>
        <CssFallbackBackdrop themeId={themeId} />
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full ${className}`}>
      <WebGLErrorBoundary fallback={<CssFallbackBackdrop themeId={themeId} />}>
        <Canvas
          camera={{ position: [0, 1.45, 9.1], fov: 46, near: 0.1, far: 100 }}
          dpr={quality === 'high' ? [1, 1.35] : [1, 1]}
          gl={{
            antialias: quality === 'high',
            powerPreference: 'default',
            alpha: false,
            stencil: false,
          }}
          style={{ width: '100%', height: '100%' }}
        >
          <CinemaEnvironment3D
            themeId={themeId}
            quality={quality}
            reducedMotion={reducedMotion}
            interactiveParallax={interactiveParallax}
            showScreen={showScreen}
            screenLabel={screenLabel}
          />
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
};

export const CinemaBackdrop = React.memo(CinemaBackdropInner);

export default CinemaBackdrop;
