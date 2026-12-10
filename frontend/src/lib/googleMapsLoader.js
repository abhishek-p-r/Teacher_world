let googleMapsPromise = null;

/**
 * Shared singleton loader for Google Maps JS API.
 * Uses a callback so we resolve immediately once google.maps.Map is ready,
 * avoiding duplicate scripts, polling intervals, and 15-second retry stalls.
 */
export function loadGoogleMapsApi(apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser environment required"));
  }

  if (window.google && window.google.maps && window.google.maps.Map) {
    return Promise.resolve(window.google);
  }

  if (!apiKey) {
    return Promise.reject(new Error("Google Maps API key not configured. Please check your environment variables."));
  }

  if (googleMapsPromise) {
    return googleMapsPromise;
  }

  googleMapsPromise = new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      googleMapsPromise = null;
      reject(new Error("Google Maps loading timed out. Please check your connection."));
    }, 10000);

    const finishSuccess = () => {
      clearTimeout(timeoutId);
      if (window.google && window.google.maps) {
        resolve(window.google);
      } else {
        googleMapsPromise = null;
        reject(new Error("Google Maps loaded but failed to initialize."));
      }
    };

    const previousAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      clearTimeout(timeoutId);
      googleMapsPromise = null;
      if (typeof previousAuthFailure === "function") {
        try { previousAuthFailure(); } catch (_) {}
      }
      reject(new Error("Google Maps authentication failed. Please check your API key and billing setup."));
    };

    const existing = document.querySelector('script[src*="maps.googleapis.com/maps/api/js"]');
    if (existing) {
      existing.addEventListener("load", finishSuccess, { once: true });
      existing.addEventListener("error", () => {
        clearTimeout(timeoutId);
        googleMapsPromise = null;
        reject(new Error("Failed to load Google Maps."));
      }, { once: true });
      return;
    }

    const cbName = "__twGoogleMapsReady";
    window[cbName] = () => {
      try {
        delete window[cbName];
      } catch (_) {}
      finishSuccess();
    };

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&v=weekly&loading=async&callback=${cbName}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      clearTimeout(timeoutId);
      googleMapsPromise = null;
      reject(new Error("Failed to load Google Maps. Please check your internet connection and API key."));
    };
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}
