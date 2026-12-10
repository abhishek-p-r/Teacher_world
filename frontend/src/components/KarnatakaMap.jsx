import React, { useEffect, useRef, useState } from 'react'

let leafletPromise = null

function loadLeafletAssets() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'))
  if (window.L) return Promise.resolve(window.L)
  if (leafletPromise) return leafletPromise

  if (!document.querySelector('link[href*="leaflet.css"]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'
    document.head.appendChild(link)
  }

  leafletPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src*="leaflet"]')
    if (existing) {
      if (window.L) return resolve(window.L)
      existing.addEventListener('load', () => resolve(window.L), { once: true })
      existing.addEventListener('error', () => {
        leafletPromise = null
        reject(new Error('Failed to load Leaflet'))
      }, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'
    script.async = true
    script.onload = () => resolve(window.L)
    script.onerror = () => {
      // Fallback to unpkg if jsDelivr fails
      const fallback = document.createElement('script')
      fallback.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
      fallback.async = true
      fallback.onload = () => resolve(window.L)
      fallback.onerror = (err) => {
        leafletPromise = null
        reject(err)
      }
      document.head.appendChild(fallback)
    }
    document.head.appendChild(script)
  })

  return leafletPromise
}

const KarnatakaMap = ({
  center = [14.0, 76.25],
  zoom = 7,
  markers = [],
  onMarkerClick,
  onMapClick,
  height = "400px",
  interactive = true,
  showControls = true
}) => {
  const mapRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const [isLoaded, setIsLoaded] = useState(false)
  const [loadError, setLoadError] = useState("")

  // Karnataka bounds
  const karnatakaBounds = {
    north: 18.5,
    south: 11.5,
    east: 78.5,
    west: 74.0
  }

  useEffect(() => {
    let cancelled = false
    loadLeafletAssets()
      .then(() => {
        if (!cancelled) initializeMap()
      })
      .catch(() => {
        if (!cancelled) setLoadError('Map failed to load. You can enter latitude and longitude manually below.')
      })

    return () => {
      cancelled = true
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [])

  const initializeMap = () => {
    if (!mapRef.current || mapInstanceRef.current) return

    // Initialize map with Karnataka bounds
    mapInstanceRef.current = window.L.map(mapRef.current, {
      center: center,
      zoom: zoom,
      maxBounds: [
        [karnatakaBounds.south, karnatakaBounds.west],
        [karnatakaBounds.north, karnatakaBounds.east]
      ],
      maxBoundsViscosity: 1.0,
      zoomControl: showControls,
      scrollWheelZoom: interactive,
      dragging: interactive,
      touchZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive
    })

    // Add OpenStreetMap tiles
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 18,
      minZoom: 6
    }).addTo(mapInstanceRef.current)

    // Add Karnataka boundary overlay (simplified)
    addKarnatakaBoundary()

    // Add markers
    markers.forEach(marker => {
      const markerInstance = window.L.marker([marker.lat, marker.lng])
        .addTo(mapInstanceRef.current)

      if (marker.popup) {
        markerInstance.bindPopup(marker.popup)
      }

      if (onMarkerClick && marker.onClick) {
        markerInstance.on('click', () => onMarkerClick(marker))
      }
    })

    // Add map click event listener
    if (onMapClick) {
      mapInstanceRef.current.on('click', (e) => {
        onMapClick(e.latlng)
      })
    }

    setIsLoaded(true)
  }

  const addKarnatakaBoundary = () => {
    // Simplified Karnataka boundary coordinates
    const karnatakaBoundary = [
      [18.5, 74.0], [18.5, 78.5], [11.5, 78.5], [11.5, 74.0], [18.5, 74.0]
    ]

    window.L.polygon(karnatakaBoundary, {
      color: '#0066cc',
      weight: 2,
      fillColor: '#0066cc',
      fillOpacity: 0.1,
      dashArray: '5, 5'
    }).addTo(mapInstanceRef.current)
  }

  const updateMarkers = (newMarkers) => {
    if (!mapInstanceRef.current || !isLoaded) return

    // Clear existing markers
    mapInstanceRef.current.eachLayer((layer) => {
      if (layer instanceof window.L.Marker) {
        mapInstanceRef.current.removeLayer(layer)
      }
    })

    // Add new markers
    newMarkers.forEach(marker => {
      const markerInstance = window.L.marker([marker.lat, marker.lng])
        .addTo(mapInstanceRef.current)

      if (marker.popup) {
        markerInstance.bindPopup(marker.popup)
      }

      if (onMarkerClick && marker.onClick) {
        markerInstance.on('click', () => onMarkerClick(marker))
      }
    })
  }

  // Update markers when markers prop changes
  useEffect(() => {
    if (isLoaded) {
      updateMarkers(markers)
    }
  }, [markers, isLoaded])

  return (
    <div style={{ position: 'relative', width: '100%', height }}>
      {!isLoaded && (
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f5f5f5',
          zIndex: 1
        }}>
          {loadError ? (
            <p style={{ color: '#991b1b', padding: '1rem', textAlign: 'center' }}>{loadError}</p>
          ) : (
            <div style={{ textAlign: 'center' }}>
              <div style={{
                width: '40px',
                height: '40px',
                border: '4px solid #f3f3f3',
                borderTop: '4px solid #0066cc',
                borderRadius: '50%',
                animation: 'spin 1s linear infinite',
                margin: '0 auto 10px'
              }}></div>
              <p>Loading Map...</p>
            </div>
          )}
        </div>
      )}
      <div
        ref={mapRef}
        style={{
          width: '100%',
          height: '100%',
          borderRadius: '8px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)'
        }}
      />
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        .leaflet-control-container {
          font-family: inherit;
        }
        .leaflet-popup-content-wrapper {
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.15);
        }
        .leaflet-popup-tip {
          background-color: white;
        }
      `}</style>
    </div>
  )
}

export default KarnatakaMap
