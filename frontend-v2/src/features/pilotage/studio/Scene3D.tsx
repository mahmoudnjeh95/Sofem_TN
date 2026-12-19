import { useRef, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { useT } from '../../../i18n'
import { exportImage } from './exportImage'
import { reducedMotion, webglOk } from './webgl'

/** A 3D chart frame: WebGL guard (the caller still shows a table), orbit controls, PNG export. `children` live inside the canvas. */
export function Scene3D({ label, name, camera = [8.5, 6, 11], children, height = 'h-[420px]', onMiss, still, overlay }: { label: string; name: string; camera?: [number, number, number]; children: ReactNode; height?: string; onMiss?: () => void; still?: boolean; overlay?: ReactNode }) {
  const { t } = useT()
  const [ok] = useState(webglOk)
  const box = useRef<HTMLDivElement>(null)
  if (!ok) return <p className="rounded-lg border border-line p-4 text-muted">{t('studio.noWebgl')}</p>
  return (
    <div className="relative">
      <div ref={box} role="img" aria-label={label} className={`${height} relative w-full overflow-hidden rounded-lg border border-line bg-surface-2`}>
        <Canvas onPointerMissed={onMiss} dpr={[1, 2]} camera={{ position: camera, fov: 45 }} gl={{ preserveDrawingBuffer: true, antialias: true }}>
          <ambientLight intensity={0.9} />
          <directionalLight position={[6, 10, 6]} intensity={1.6} />
          <directionalLight position={[-6, 4, -4]} intensity={0.5} />
          {children}
          <OrbitControls target={[0, 2, 0]} enableDamping makeDefault autoRotate={!reducedMotion() && !still} autoRotateSpeed={0.6} maxPolarAngle={Math.PI / 2.05} minDistance={6} maxDistance={30} />
        </Canvas>
        {overlay}
      </div>
      <button type="button" onClick={() => box.current && exportImage(box.current, name)}
        className="absolute end-2 top-2 rounded-md border border-line bg-surface/90 px-2 py-1 text-sm hover:bg-surface-3">{t('studio.png')}</button>
      <p className="mt-1 text-sm text-muted">{t('studio.dragHint')}</p>
    </div>
  )
}
