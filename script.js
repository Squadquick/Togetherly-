
async function createRoom() {
  const roomCode = Math.random()
    .toString(36)
    .substring(2, 8)
    .toUpperCase();

  const { data, error } = await supabaseClient
    .from("rooms")
    .insert({
      room_code: roomCode,
      movie_url: null,
      is_playing: false,
      playback_position: 0
    })
    .select()
    .single();

  if (error) {
    alert("Couldn't create room: " + error.message);
    return;
  }

  window.location.href =
    "Room.html?code=" + encodeURIComponent(roomCode);
}

async function joinRoom() {
  const roomCode = prompt("Enter your friend's room code:");

  if (!roomCode) return;

  const cleanCode = roomCode.trim().toUpperCase();

  const { data, error } = await supabaseClient
    .from("rooms")
    .select("room_code")
    .eq("room_code", cleanCode)
    .maybeSingle();

  if (error) {
    alert("Something went wrong: " + error.message);
    return;
  }

  if (!data) {
    alert("Room not found! Check the code and try again. ♡");
    return;
  }

  window.location.href =
    "Room.html?code=" + encodeURIComponent(cleanCode);
}
