import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * One lightweight 3D hero element: a wireframe icosahedron core with a
 * drifting particle shell. Capped pixel ratio, no post-processing, small
 * geometry — built to run smoothly on ordinary laptops. A CSS glow sits
 * behind the canvas so the hero still looks right if WebGL is unavailable.
 */
function Core() {
  const group = useRef<THREE.Group>(null);
  const points = useRef<THREE.Points>(null);

  const particles = useMemo(() => {
    const count = 700;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 2.4 + Math.random() * 1.4;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    return positions;
  }, []);

  useFrame((state, delta) => {
    if (group.current) {
      group.current.rotation.y += delta * 0.12;
      group.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.15) * 0.15;
    }
    if (points.current) points.current.rotation.y -= delta * 0.05;
  });

  return (
    <group ref={group}>
      <mesh>
        <icosahedronGeometry args={[1.55, 1]} />
        <meshBasicMaterial color="#3b82f6" wireframe transparent opacity={0.55} />
      </mesh>
      <mesh>
        <icosahedronGeometry args={[1.05, 2]} />
        <meshStandardMaterial color="#0a1628" emissive="#1d4ed8" emissiveIntensity={0.35} roughness={0.4} metalness={0.6} />
      </mesh>
      <points ref={points}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#22d3ee" size={0.035} transparent opacity={0.8} sizeAttenuation />
      </points>
    </group>
  );
}

export default function Orb({ className = "" }: { className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <div className="absolute inset-0 rounded-full bg-blue-600/25 blur-3xl" />
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: [0, 0, 6], fov: 42 }}
        gl={{ antialias: true, powerPreference: "high-performance", alpha: true }}
      >
        <ambientLight intensity={0.6} />
        <pointLight position={[4, 4, 4]} intensity={30} color="#60a5fa" />
        <Core />
      </Canvas>
    </div>
  );
}
