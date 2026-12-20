import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import * as THREE from 'three';
import { getThemeMeta, type CinemaThemeId, type GraphicsQuality } from '@shared/index';

interface CinemaEnvironmentProps {
  themeId: CinemaThemeId;
  quality?: GraphicsQuality;
  reducedMotion?: boolean;
  interactiveParallax?: boolean;
  showScreen?: boolean;
  screenLabel?: string;
}

function createScreenCanvasTexture(accentHex: string, secondaryHex: string, label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 440;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, '#090912');
  grad.addColorStop(0.35, accentHex + '55');
  grad.addColorStop(0.68, secondaryHex + '44');
  grad.addColorStop(1, '#080811');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Cinematic radial center light
  const radial = ctx.createRadialGradient(512, 220, 30, 512, 220, 440);
  radial.addColorStop(0, 'rgba(255,255,255,0.28)');
  radial.addColorStop(0.45, accentHex + '30');
  radial.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle horizontal anamorphic flare
  const flare = ctx.createLinearGradient(120, 220, 904, 220);
  flare.addColorStop(0, 'rgba(255,255,255,0)');
  flare.addColorStop(0.5, 'rgba(219,234,254,0.38)');
  flare.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = flare;
  ctx.fillRect(120, 217, 784, 6);

  // Widescreen letterbox framing hints
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

  if (label) {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = '600 44px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 - 8);

    ctx.fillStyle = 'rgba(226,232,240,0.58)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText('SYNCHRONIZED  •  3D PRIVATE SCREENING', canvas.width / 2, canvas.height / 2 + 40);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Instanced tiered cinema seats for high visual fidelity with ultra-low draw calls
const TheaterSeats: React.FC<{ seatColor: string; accentHex: string; rows?: number }> = ({
  seatColor,
  accentHex,
  rows = 5,
}) => {
  const baseMeshRef = useRef<THREE.InstancedMesh>(null);
  const backMeshRef = useRef<THREE.InstancedMesh>(null);
  const armMeshRef = useRef<THREE.InstancedMesh>(null);

  const seatPositions = useMemo(() => {
    const items: { x: number; y: number; z: number; rotY: number }[] = [];
    for (let r = 0; r < rows; r++) {
      const z = 1.6 + r * 1.65;
      const y = -2.2 + r * 0.42;
      const count = 10;
      for (let i = 0; i < count; i++) {
        // Leave central aisle gap
        const offset = i - (count - 1) / 2;
        const aisleGap = offset < 0 ? -0.45 : 0.45;
        const x = offset * 1.18 + aisleGap;
        const curveZ = -Math.pow(Math.abs(offset) * 0.19, 2) * 1.5;
        const rotY = -offset * 0.045;
        items.push({ x, y, z: z + curveZ, rotY });
      }
    }
    return items;
  }, [rows]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    seatPositions.forEach((s, idx) => {
      // Cushion base
      dummy.position.set(s.x, s.y + 0.36, s.z);
      dummy.rotation.set(0, s.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      baseMeshRef.current?.setMatrixAt(idx, dummy.matrix);

      // Seat backrest
      dummy.position.set(s.x, s.y + 0.88, s.z + 0.28);
      dummy.rotation.set(-0.14, s.rotY, 0);
      dummy.updateMatrix();
      backMeshRef.current?.setMatrixAt(idx, dummy.matrix);

      // Subtle headrest bar
      dummy.position.set(s.x, s.y + 1.24, s.z + 0.33);
      dummy.rotation.set(-0.14, s.rotY, 0);
      dummy.updateMatrix();
      armMeshRef.current?.setMatrixAt(idx, dummy.matrix);
    });
    if (baseMeshRef.current) baseMeshRef.current.instanceMatrix.needsUpdate = true;
    if (backMeshRef.current) backMeshRef.current.instanceMatrix.needsUpdate = true;
    if (armMeshRef.current) armMeshRef.current.instanceMatrix.needsUpdate = true;
  }, [seatPositions]);

  return (
    <group>
      <instancedMesh ref={baseMeshRef} args={[undefined, undefined, seatPositions.length]}>
        <boxGeometry args={[0.78, 0.22, 0.72]} />
        <meshStandardMaterial color={seatColor} roughness={0.78} metalness={0.08} />
      </instancedMesh>
      <instancedMesh ref={backMeshRef} args={[undefined, undefined, seatPositions.length]}>
        <boxGeometry args={[0.76, 0.82, 0.2]} />
        <meshStandardMaterial color={seatColor} roughness={0.72} metalness={0.1} />
      </instancedMesh>
      <instancedMesh ref={armMeshRef} args={[undefined, undefined, seatPositions.length]}>
        <boxGeometry args={[0.72, 0.08, 0.22]} />
        <meshStandardMaterial
          color={accentHex}
          roughness={0.5}
          metalness={0.45}
          emissive={accentHex}
          emissiveIntensity={0.08}
        />
      </instancedMesh>

      {/* Stepped floor platforms */}
      {Array.from({ length: rows }).map((_, r) => (
        <mesh key={r} position={[0, -2.42 + r * 0.42, 1.8 + r * 1.65]}>
          <boxGeometry args={[18, 0.44, 1.85]} />
          <meshStandardMaterial color="#0b0b12" roughness={0.9} metalness={0.06} />
        </mesh>
      ))}

      {/* Glowing central aisle LED strips */}
      {Array.from({ length: rows }).map((_, r) => (
        <React.Fragment key={`led-${r}`}>
          <mesh position={[-0.58, -2.18 + r * 0.42, 1.2 + r * 1.65]}>
            <boxGeometry args={[0.06, 0.03, 1.1]} />
            <meshBasicMaterial color={accentHex} transparent opacity={0.65} />
          </mesh>
          <mesh position={[0.58, -2.18 + r * 0.42, 1.2 + r * 1.65]}>
            <boxGeometry args={[0.06, 0.03, 1.1]} />
            <meshBasicMaterial color={accentHex} transparent opacity={0.65} />
          </mesh>
        </React.Fragment>
      ))}
    </group>
  );
};

const FloatingMotes: React.FC<{ count: number; color: string; reducedMotion: boolean }> = ({
  count,
  color,
  reducedMotion,
}) => {
  const pointsRef = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 18;
      arr[i * 3 + 1] = Math.random() * 8 - 1.5;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 16 - 2;
    }
    return arr;
  }, [count]);

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return g;
  }, [positions]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state) => {
    if (reducedMotion || !pointsRef.current) return;
    const t = state.clock.getElapsedTime();
    pointsRef.current.rotation.y = t * 0.018;
    pointsRef.current.position.y = Math.sin(t * 0.25) * 0.22;
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial
        color={color}
        size={0.075}
        transparent
        opacity={0.58}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
};

export const CinemaEnvironment3D: React.FC<CinemaEnvironmentProps> = ({
  themeId,
  quality = 'balanced',
  reducedMotion = false,
  interactiveParallax = true,
  showScreen = true,
  screenLabel = 'CINORA',
}) => {
  const theme = getThemeMeta(themeId);
  const { camera, pointer } = useThree();
  const beamRef = useRef<THREE.Mesh>(null);
  const planetRef = useRef<THREE.Group>(null);
  const lanternsRef = useRef<THREE.Group>(null);

  const screenTexture = useMemo(
    () => createScreenCanvasTexture(theme.accentHex, theme.secondaryHex, screenLabel),
    [theme.accentHex, theme.secondaryHex, screenLabel]
  );

  useEffect(() => {
    return () => {
      screenTexture.dispose();
    };
  }, [screenTexture]);

  const moteCount = quality === 'high' ? 220 : 110;
  const seatRows = quality === 'high' ? 5 : 4;

  // Smooth camera breathing + mouse parallax
  const targetPos = useMemo(() => new THREE.Vector3(0, 1.35, 9.2), []);
  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const driftX = reducedMotion ? 0 : Math.sin(t * 0.2) * 0.45;
    const driftY = reducedMotion ? 0 : Math.cos(t * 0.16) * 0.18;
    const mouseX = interactiveParallax && !reducedMotion ? pointer.x * 1.15 : 0;
    const mouseY = interactiveParallax && !reducedMotion ? pointer.y * 0.48 : 0;

    targetPos.set(driftX + mouseX, 1.45 + driftY + mouseY, 9.1);
    camera.position.lerp(targetPos, 0.035);
    camera.lookAt(0, 1.2, -5.2);

    if (beamRef.current && !reducedMotion) {
      const mat = beamRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.055 + Math.sin(t * 1.4) * 0.014;
    }

    if (planetRef.current && !reducedMotion) {
      planetRef.current.rotation.y = t * 0.03;
    }

    if (lanternsRef.current && !reducedMotion) {
      lanternsRef.current.children.forEach((child, idx) => {
        child.position.y = Math.sin(t * 0.5 + idx * 1.3) * 0.25 + (idx % 2 === 0 ? 3.2 : 2.1);
      });
    }
  });

  return (
    <>
      <color attach="background" args={[theme.bgHex]} />
      <fog attach="fog" args={[theme.fogColor, 10, 32]} />

      {/* Atmospheric lighting */}
      <ambientLight intensity={theme.ambientIntensity} color="#e2e8f0" />
      <directionalLight position={[0, 7, 5]} intensity={0.45} color={theme.accentHex} />
      <pointLight position={[0, 2.2, -4.4]} intensity={3.2} distance={16} color={theme.accentHex} />
      <pointLight position={[-6.5, 2.5, 1.5]} intensity={1.8} distance={12} color={theme.secondaryHex} />
      <pointLight position={[6.5, 2.5, 1.5]} intensity={1.8} distance={12} color={theme.accentHex} />

      {/* Floating cinema screen */}
      {showScreen && (
        <group position={[0, 2.15, -6.2]}>
          {/* Outer bezel frame */}
          <mesh position={[0, 0, -0.14]}>
            <boxGeometry args={[12.55, 5.45, 0.22]} />
            <meshStandardMaterial color="#0b0c12" roughness={0.4} metalness={0.7} />
          </mesh>
          {/* Ambient halo behind screen */}
          <mesh position={[0, 0, -0.28]}>
            <planeGeometry args={[14.2, 6.9]} />
            <meshBasicMaterial color={theme.accentHex} transparent opacity={0.18} />
          </mesh>
          {/* Main glowing projection canvas */}
          <mesh>
            <planeGeometry args={[12.15, 5.05]} />
            <meshBasicMaterial map={screenTexture} toneMapped={false} />
          </mesh>
          {/* Screen stage ledge */}
          <mesh position={[0, -3.1, 0.7]}>
            <boxGeometry args={[15.5, 0.25, 2.2]} />
            <meshStandardMaterial color={theme.floorColor} roughness={0.6} metalness={0.25} />
          </mesh>
          {/* Stage edge accent strip */}
          <mesh position={[0, -2.97, 1.8]}>
            <boxGeometry args={[14.2, 0.04, 0.06]} />
            <meshBasicMaterial color={theme.secondaryHex} transparent opacity={0.75} />
          </mesh>
        </group>
      )}

      {/* Subtle volumetric projector beam */}
      {showScreen && (
        <mesh ref={beamRef} position={[0, 3.0, 2.0]} rotation={[Math.PI / 2 - 0.1, 0, 0]}>
          <coneGeometry args={[6.1, 16.5, 24, 1, true]} />
          <meshBasicMaterial
            color={theme.accentHex}
            transparent
            opacity={0.055}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {/* Architectural side acoustic ribs */}
      {themeId !== 'space' && (
        <group>
          {[-8.2, 8.2].map((xSide) => (
            <group key={xSide}>
              <mesh position={[xSide, 2.2, 0.5]}>
                <boxGeometry args={[0.35, 11, 20]} />
                <meshStandardMaterial color={theme.wallColor} roughness={0.85} metalness={0.12} />
              </mesh>
              {[-4, -1.5, 1, 3.5, 6].map((zRib, i) => (
                <group key={i} position={[xSide > 0 ? xSide - 0.28 : xSide + 0.28, 2.2, zRib]}>
                  <mesh>
                    <boxGeometry args={[0.28, 9.8, 0.36]} />
                    <meshStandardMaterial color="#181822" roughness={0.6} metalness={0.35} />
                  </mesh>
                  {/* Wall sconce accent bar */}
                  <mesh position={[xSide > 0 ? -0.15 : 0.15, 0.4, 0]}>
                    <boxGeometry args={[0.04, themeId === 'cyberpunk' ? 5.6 : 1.6, 0.08]} />
                    <meshBasicMaterial
                      color={i % 2 === 0 ? theme.accentHex : theme.secondaryHex}
                      transparent
                      opacity={themeId === 'minimal' ? 0.38 : 0.72}
                    />
                  </mesh>
                </group>
              ))}
            </group>
          ))}

          {/* Ceiling acoustic panels */}
          <mesh position={[0, 7.2, 0.2]}>
            <boxGeometry args={[17, 0.4, 21]} />
            <meshStandardMaterial color={theme.bgHex} roughness={0.9} metalness={0.1} />
          </mesh>
        </group>
      )}

      {/* Theme-specific signature elements */}
      {themeId === 'space' && (
        <group>
          <Stars radius={55} depth={35} count={quality === 'high' ? 1800 : 900} factor={3.2} saturation={0.4} fade speed={reducedMotion ? 0 : 0.6} />
          <group ref={planetRef} position={[11, 5.5, -18]}>
            <mesh>
              <sphereGeometry args={[3.4, 28, 28]} />
              <meshStandardMaterial color="#312e81" roughness={0.7} metalness={0.15} emissive="#4338ca" emissiveIntensity={0.22} />
            </mesh>
            <mesh rotation={[Math.PI / 2.35, 0.25, 0]}>
              <ringGeometry args={[4.4, 6.4, 48]} />
              <meshBasicMaterial color="#38bdf8" transparent opacity={0.28} side={THREE.DoubleSide} />
            </mesh>
          </group>
        </group>
      )}

      {themeId === 'romantic' && (
        <group ref={lanternsRef}>
          {[
            [-6.4, 3.2, -3.2],
            [6.4, 3.0, -3.2],
            [-5.8, 2.2, 1.4],
            [5.8, 2.4, 1.4],
            [-4.6, 3.5, 4.2],
            [4.6, 3.3, 4.2],
          ].map((pos, idx) => (
            <group key={idx} position={pos as [number, number, number]}>
              <mesh>
                <sphereGeometry args={[0.24, 14, 14]} />
                <meshBasicMaterial color={idx % 2 === 0 ? '#f472b6' : '#fbbf24'} transparent opacity={0.85} />
              </mesh>
              <mesh>
                <sphereGeometry args={[0.52, 12, 12]} />
                <meshBasicMaterial color={idx % 2 === 0 ? '#c084fc' : '#fb7185'} transparent opacity={0.16} depthWrite={false} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {themeId === 'cyberpunk' && (
        <group>
          {[-4.5, -1.2, 2.2, 5.5].map((z, i) => (
            <mesh key={i} position={[0, 6.65, z]}>
              <boxGeometry args={[15.5, 0.06, 0.1]} />
              <meshBasicMaterial color={i % 2 === 0 ? '#22d3ee' : '#6366f1'} transparent opacity={0.55} />
            </mesh>
          ))}
        </group>
      )}

      {themeId === 'luxury' && (
        <group>
          <mesh position={[0, 6.85, -5.2]}>
            <boxGeometry args={[14.5, 0.05, 0.12]} />
            <meshBasicMaterial color="#d4a359" transparent opacity={0.58} />
          </mesh>
          <mesh position={[0, -1.9, -4.4]}>
            <boxGeometry args={[16, 0.05, 0.08]} />
            <meshBasicMaterial color="#d4a359" transparent opacity={0.45} />
          </mesh>
        </group>
      )}

      {/* Main theater seating */}
      <TheaterSeats seatColor={theme.seatColor} accentHex={theme.accentHex} rows={seatRows} />

      {/* Floor base */}
      <mesh position={[0, -2.65, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[28, 32]} />
        <meshStandardMaterial color={theme.floorColor} roughness={0.88} metalness={0.12} />
      </mesh>

      {/* Atmospheric floating particles */}
      <FloatingMotes
        count={moteCount}
        color={themeId === 'romantic' ? '#f5d0fe' : themeId === 'luxury' ? '#fde68a' : theme.accentHex}
        reducedMotion={reducedMotion}
      />
    </>
  );
};
