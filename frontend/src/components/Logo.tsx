import { getConfig } from '@/config'
import { useState } from 'react'

interface LogoProps {
  src?: string
  className?: string
  onLoad?: () => void
  onError?: () => void
}

export function Logo({ src, className = '', onLoad, onError }: LogoProps) {
  const [hasError, setHasError] = useState(false)

  if (hasError) {
    return null
  }

  return (
    <img
      src={src ?? `${getConfig().apiBaseUrl}/config/logo`}
      alt="Logo"
      className={className}
      onLoad={onLoad}
      onError={() => {
        setHasError(true)
        onError?.();
      }}
    />
  )
}
