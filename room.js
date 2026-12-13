const roomCode = new URLSearchParams(
  window.location.search
).get("code");

const screen = document.getElementById("movieScreen");
const statusText = document.getElementById("status");
const urlInput = document.getElementById("movieUrl");

let room = null;
let player = null;
let playerType = null;
let applyingRemote = false;
let lastSavedPosition = 0;
let lastSavedTime = 0;
let currentMovieUrl = null;
let youtubeReadyPromise = null;

function setStatus(message) {
  statusText.textContent = message;
}

function getYouTubeId(url) {
  try {
    const parsed = new URL(url);

    if (parsed.hostname === "youtu.be") {
      return parsed.pathname.slice(1);
    }

    if (
      parsed.hostname.includes("youtube.com") ||
      parsed.hostname.includes("youtube-nocookie.com")
    ) {
      if (parsed.searchParams.get("v")) {
        return parsed.searchParams.get("v");
      }

      const parts = parsed.pathname.split("/");

      if (["embed", "shorts", "live"].includes(parts[1])) {
        return parts[2];
      }
    }
  } catch (error) {
    return null;
  }

  return null;
}

function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) {
    return Promise.resolve();
  }

  if (youtubeReadyPromise) {
    return youtubeReadyPromise;
  }

  youtubeReadyPromise = new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = resolve;

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";

    document.head.appendChild(script);
  });

  return youtubeReadyPromise;
}

async function updateRoom(changes) {
  const { error } = await supabaseClient
    .from("rooms")
    .update(changes)
    .eq("room_code", roomCode);

  if (error) {
    console.error(error);
    setStatus("Couldn't sync. Check your connection.");
  }
}

function getPosition() {
  if (playerType === "youtube" && player) {
    return player.getCurrentTime() || 0;
  }

  if (playerType === "video" && player) {
    return player.currentTime || 0;
  }

  return 0;
}

async function savePlayback(isPlaying) {
  if (applyingRemote || !room) return;

  const position = getPosition();

  lastSavedPosition = position;
  lastSavedTime = Date.now();

  await updateRoom({
    is_playing: isPlaying,
    playback_position: position
  });
}

function removePlayer() {
  if (playerType === "video" && player) {
    player.pause();
  }

  if (playerType === "youtube" && player) {
    player.destroy();
  }

  player = null;
  playerType = null;
  screen.innerHTML = "";
}

async function loadMovie(url, position = 0, isPlaying = false) {
  if (!url) return;

  applyingRemote = true;
  removePlayer();

  currentMovieUrl = url;
  urlInput.value = url;

  const youtubeId = getYouTubeId(url);

  if (youtubeId) {
    playerType = "youtube";

    screen.innerHTML = `
      <div id="youtubePlayer"></div>
    `;

    await loadYouTubeAPI();

    player = new YT.Player("youtubePlayer", {
      width: "100%",
      height: "100%",
      videoId: youtubeId,

      playerVars: {
        autoplay: 0,
        controls: 1,
        rel: 0
      },

      events: {
        onReady: function () {
          player.seekTo(position, true);

          if (isPlaying) {
            player.playVideo();
          }

          applyingRemote = false;
          setStatus("Movie loaded ♡");
        },

        onStateChange: function (event) {
          if (applyingRemote) return;

          if (event.data === YT.PlayerState.PLAYING) {
            savePlayback(true);
          }

          if (event.data === YT.PlayerState.PAUSED) {
            savePlayback(false);
          }
        },

        onError: function () {
          applyingRemote = false;
          setStatus("This YouTube video cannot be played here.");
        }
      }
    });

  } else {
    playerType = "video";

    const video = document.createElement("video");

    video.src = url;
    video.controls = true;
    video.playsInline = true;
    video.style.width = "100%";
    video.style.height = "100%";
    video.style.objectFit = "contain";

    screen.appendChild(video);

    player = video;

    video.addEventListener("loadedmetadata", async function () {
      video.currentTime = position;

      if (isPlaying) {
        try {
          await video.play();
        } catch (error) {
          setStatus("Press play to start the movie.");
        }
      }

      applyingRemote = false;
      setStatus("Movie loaded ♡");
    });

    video.addEventListener("play", function () {
      savePlayback(true);
    });

    video.addEventListener("pause", function () {
      savePlayback(false);
    });

    video.addEventListener("seeking", function () {
      savePlayback(!video.paused);
    });

    video.addEventListener("error", function () {
      applyingRemote = false;
      setStatus("Couldn't load this video. Check the link.");
    });
  }
}

async function loadRoom() {
  if (!roomCode) {
    setStatus("No room code found!");
    return;
  }

  document.getElementById("roomCode").textContent =
    "Room code: " + roomCode;

  const { data, error } = await supabaseClient
    .from("rooms")
    .select("*")
    .eq("room_code", roomCode)
    .maybeSingle();

  if (error || !data) {
    setStatus("Room not found. Check your room code.");
    return;
  }

  room = data;

  setStatus("Connected to your room ♡");

  if (room.movie_url) {
    await loadMovie(
      room.movie_url,
      room.playback_position || 0,
      room.is_playing
    );
  }

  listenForChanges();
}

function listenForChanges() {
  supabaseClient
    .channel("room-" + roomCode)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "rooms",
        filter: "room_code=eq." + roomCode
      },
      async function (payload) {
        const updated = payload.new;

        if (updated.movie_url !== currentMovieUrl) {
          room = updated;

          if (updated.movie_url) {
            await loadMovie(
              updated.movie_url,
              updated.playback_position || 0,
              updated.is_playing
            );
          }

          return;
        }

        room = updated;

        if (!player || applyingRemote) return;

        applyingRemote = true;

        const position = updated.playback_position || 0;
        const currentPosition = getPosition();

        if (Math.abs(currentPosition - position) > 2) {
          if (playerType === "youtube") {
            player.seekTo(position, true);
          } else {
            player.currentTime = position;
          }
        }

        if (playerType === "youtube") {
          if (updated.is_playing) {
            player.playVideo();
          } else {
            player.pauseVideo();
          }
        } else {
          if (updated.is_playing) {
            player.play().catch(() => {});
          } else {
            player.pause();
          }
        }

        setTimeout(() => {
          applyingRemote = false;
        }, 500);
      }
    )
    .subscribe();
}

document.getElementById("loadMovie").addEventListener(
  "click",
  async function () {
    const url = urlInput.value.trim();

    if (!url) {
      setStatus("Please paste a movie link first.");
      return;
    }

    try {
      new URL(url);
    } catch (error) {
      setStatus("Please enter a valid link.");
      return;
    }

    setStatus("Loading movie...");

    await updateRoom({
      movie_url: url,
      is_playing: false,
      playback_position: 0
    });

    await loadMovie(url, 0, false);
  }
);

document.getElementById("playButton").addEventListener(
  "click",
  function () {
    if (!player) return;

    if (playerType === "youtube") {
      player.playVideo();
    } else {
      player.play().catch(() => {
        setStatus("Couldn't play this video.");
      });
    }
  }
);

document.getElementById("pauseButton").addEventListener(
  "click",
  function () {
    if (!player) return;

    if (playerType === "youtube") {
      player.pauseVideo();
    } else {
      player.pause();
    }
  }
);

// Keep playback position updated for YouTube videos.
setInterval(function () {
  if (
    !player ||
    !room ||
    applyingRemote ||
    !room.is_playing
  ) {
    return;
  }

  if (Date.now() - lastSavedTime < 4000) return;


  const position = getPosition();

  if (Math.abs(position - lastSavedPosition) > 2) {
    savePlayback(true);
  }
}, 2000);

loadRoom();