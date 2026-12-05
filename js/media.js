function getOrderedColumns(cols) {
  return cols.slice().sort(function (a, b) {
    const orderA = Number.parseInt(getComputedStyle(a).order, 10) || 0;
    const orderB = Number.parseInt(getComputedStyle(b).order, 10) || 0;
    return orderA - orderB;
  });
}

function getFirstMediaElement(col) {
  const media = getOrderedMediaContainers(col)[0];
  return media ? media.querySelector('img, video') : null;
}

function getOrderedMediaContainers(col) {
  return Array.from(col.querySelectorAll('.media')).sort(function (a, b) {
    const orderA = Number.parseInt(getComputedStyle(a).order, 10) || 0;
    const orderB = Number.parseInt(getComputedStyle(b).order, 10) || 0;
    return orderA - orderB;
  });
}

function getColumnMedia(col) {
  return getOrderedMediaContainers(col).flatMap(function (media) {
    return Array.from(media.querySelectorAll('img, video'));
  });
}

function getDeferredMedia(col) {
  return Array.prototype.filter.call(
    col.querySelectorAll('.secondary-video, img[data-src]'),
    function (element) {
      return element !== getFirstMediaElement(col);
    },
  );
}

function waitForMedia(element) {
  if (element.tagName === 'IMG' && element.complete) return Promise.resolve();
  if (element.tagName === 'VIDEO' && element.readyState >= 2) {
    return Promise.resolve();
  }

  return new Promise(function (resolve) {
    let settled = false;
    const finish = function () {
      if (settled) return;
      settled = true;
      element.removeEventListener('load', finish);
      element.removeEventListener('loadeddata', finish);
      element.removeEventListener('error', finish);
      resolve();
    };

    element.addEventListener('load', finish, { once: true });
    element.addEventListener('loadeddata', finish, { once: true });
    element.addEventListener('error', finish, { once: true });
  });
}

function applyPoster(video) {
  if (!video.getAttribute('poster') && video.dataset.poster) {
    video.poster = video.dataset.poster;
  }
  const poster = video.getAttribute('poster');
  if (!poster || !video.parentElement || video.classList.contains('is-loaded')) return;
  // Mirror the poster as the container background so nothing grey shows
  // between the poster being dropped and the first video frame painting.
  const media = video.parentElement;
  media.style.backgroundImage = `url("${poster}")`;
  media.style.backgroundSize = 'cover';
  media.style.backgroundPosition = 'center';
}

function loadMedia(element) {
  if (!element) return Promise.resolve();

  if (element.tagName === 'IMG') {
    const revealImage = function () {
      if (element.naturalWidth > 0) {
        element.classList.add('is-loaded');
      }
    };

    element.addEventListener('load', revealImage, { once: true });
    if (!element.getAttribute('src') && element.dataset.src) {
      element.src = element.dataset.src;
    }
    if (element.complete) revealImage();
  } else {
    const revealVideo = function () {
      if (element.readyState >= 2 || element.videoWidth > 0) {
        element.classList.add('is-loaded');
        // The poster backdrop can peek out at subpixel edges once video plays.
        if (element.parentElement) element.parentElement.style.backgroundImage = '';
      }
    };

    element.addEventListener('loadeddata', revealVideo, { once: true });
    applyPoster(element);
    if (!element.getAttribute('src') && element.dataset.src) {
      element.src = element.dataset.src;
      element.load();
    }
    element.setAttribute('autoplay', '');
    const playPromise = element.play();
    if (playPromise && playPromise.catch) {
      playPromise.catch(function () {
        /* Autoplay blocked — fail silently. */
      });
    }
    if (element.readyState >= 2) revealVideo();
  }

  return waitForMedia(element);
}

export function loadAboutMedia() {
  document.querySelectorAll('.about-page img[data-src]').forEach(loadMedia);
}

export function initializeMedia(cols) {
  const orderedCols = getOrderedColumns(cols);
  const firstMedia = orderedCols.map(getFirstMediaElement).filter(Boolean);
  const isMobile = window.matchMedia('(max-width: 520px)').matches;
  const isDesktop = window.matchMedia('(min-width: 901px)').matches;
  const mediaPromises = new WeakMap();
  let desktopImagesReady = Promise.resolve();
  const loadOnce = function (element) {
    if (!mediaPromises.has(element)) {
      // On desktop, videos wait for the first images so large video
      // downloads don't starve the images in view on slow connections.
      if (
        isDesktop &&
        element.tagName === 'VIDEO' &&
        !element.getAttribute('poster') &&
        element.dataset.poster
      ) {
        element.poster = element.dataset.poster;
      }
      const start =
        isDesktop && element.tagName === 'VIDEO'
          ? desktopImagesReady.then(function () {
              return loadMedia(element);
            })
          : loadMedia(element);
      mediaPromises.set(element, start);
    }
    return mediaPromises.get(element);
  };
  let initialMediaReady = Promise.resolve();

  if (isMobile) {
    // Mobile presents one continuous visual sequence, so load every media
    // element in project order, including secondary videos and images.
    initialMediaReady = (async function () {
      for (const col of orderedCols) {
        for (const element of getColumnMedia(col)) {
          await loadOnce(element);
        }
      }
    })();
  } else {
    // Desktop shows the top media of every project immediately.
    if (isDesktop) {
      desktopImagesReady = Promise.all(
        firstMedia
          .filter(function (element) {
            return element.tagName === 'IMG';
          })
          .map(function (element) {
            return loadOnce(element);
          }),
      ).then(function () {
        // Give visible teaser images a moment to start before videos.
        return new Promise(function (resolve) {
          window.setTimeout(resolve, 300);
        });
      });
    }
    initialMediaReady = Promise.all(
      firstMedia.map(function (element) {
        return loadOnce(element);
      }),
    );

    if (isDesktop) {
      // Also load deferred media that is already visible, including a teaser
      // that only partially intersects the browser viewport.
      const visibleMediaObserver = new IntersectionObserver(
        function (entries, observer) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            observer.unobserve(entry.target);
            loadOnce(entry.target);
          });
        },
        { threshold: 0 },
      );

      // After the initial row, give bandwidth to the first column the user
      // actively scrolls instead of loading all columns' secondary media.
      cols.forEach(function (col) {
        const remainingMedia = getDeferredMedia(col);
        if (!remainingMedia.length) return;

        remainingMedia.forEach(function (element) {
          visibleMediaObserver.observe(element);
        });

        let lastScrollTop = col.scrollTop;
        let activated = false;
        const onScroll = function () {
          const currentScrollTop = col.scrollTop;
          const movedDown = currentScrollTop > lastScrollTop;
          lastScrollTop = currentScrollTop;
          if (!movedDown || activated) return;

          activated = true;
          (async function () {
            for (const element of remainingMedia) {
              await loadOnce(element);
            }
          })();
        };

        col.addEventListener('scroll', onScroll, { passive: true });
      });

      // Once everything above the fold is in, quietly fetch the remaining
      // images of all columns, interleaved so each column gets a turn.
      initialMediaReady.then(async function () {
        // Posters are small; set them first so no video area stays grey.
        cols.forEach(function (col) {
          col.querySelectorAll('video').forEach(applyPoster);
        });
        const queues = cols.map(function (col) {
          return getDeferredMedia(col).filter(function (element) {
            return element.tagName === 'IMG';
          });
        });
        const rounds = Math.max(...queues.map(function (queue) { return queue.length; }));
        for (let i = 0; i < rounds; i++) {
          await Promise.all(
            queues.map(function (queue) {
              return queue[i] ? loadOnce(queue[i]) : null;
            }),
          );
        }
      });
    }
  }

  /* The about portrait is only needed once the project media is in. */
  initialMediaReady.then(loadAboutMedia);

  /* Mobile and desktop use explicit queues plus desktop viewport loading. */
  if (isMobile || isDesktop) return;

  /* Tablet keeps intersection-based loading inside its grouped scroll roots. */
  cols.forEach(function (col) {
    const lazyEls = getDeferredMedia(col);
    if (!lazyEls.length) return;

    const stage = col.closest('.stage');
    const observer = new IntersectionObserver(
      function (entries, obs) {
        initialMediaReady.then(function () {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            const el = entry.target;
            loadOnce(el);
            obs.unobserve(el);
          });
        });
      },
      {
        root: (function () {
          const group = col.closest('.col-group');
          if (group && getComputedStyle(group).display !== 'contents') return group;
          return getComputedStyle(col).overflowY === 'auto' ? col : stage;
        })(),
        rootMargin: '200px 0px',
        threshold: 0.1,
      },
    );

    lazyEls.forEach(function (el) {
      observer.observe(el);
    });
  });
}
