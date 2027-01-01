# Next up

1. [x] Backup and restore for settings, notes, listening history and playlists
2. [x] BPM, key and credits looked up online for Song details (off unless turned on)
3. [ ] Scrobbling to Last.fm (postponed until there is an API key; ListenBrainz is done)
4. [x] Show the current song as your Discord status

# Lyrics

5. [x] Pick different lyrics or fix wrong ones, with timing saved per song
6. [x] Translated lyrics (romanized lyrics are done)
7. [x] Read synced lyrics stored in MP3 tags (SYLT)
8. [x] Use .lrc files and tag lyrics on the phone web player and Car Thing

# Your music

9. [x] Smart playlists that fill themselves, such as most played or recently added
10. [x] Import and export M3U playlists
11. [x] Even out volume between songs (ReplayGain)
12. [x] A real equalizer and playback speed
13. [x] Gapless playback and crossfade on desktop

# Visualizers and stats

14. [x] Estimate BPM from the audio and sync visualizers to the beat
15. [x] Year in review cards to save and share

# Desktop, phone and connections

16. [x] Start with the computer and close to the tray
17. [x] Pair devices before they can use the local server
18. [x] File details and local lyrics on Android
19. [x] Follow Spotify, Apple Music and VLC on macOS

† From reading the code only, so check it first.

# Show what's happening

20. [x] Messages after adding to a queue or playlist, with Undo after removing something †
21. [x] Show "Reconnecting…" on the phone web player when the connection is lost
22. [x] Show playback errors on every screen, including Ambient
23. [x] Show whether the local server is running, and say so when port 4190 is taken

# Stream overlay

24. [x] Keep the current lyric up to date even when no lyrics are open in Glint
25. [x] Update only what changed, so animations don't restart every 550 ms
26. [x] Let a corner radius of 0 stay 0 instead of becoming 20
27. [x] Hide the overlay when the connection is lost
28. [x] Saved OBS presets, and a mode that only shows the overlay when the song changes †

# Library and queue

29. [x] Return to the same place in a list after going back
30. [x] Queue every match when playing from shortened search results
31. [x] Bring back the last queue after a restart †
32. [x] Select several songs at once †
33. [x] Clear the queue, undo changes, and save it as a playlist †
34. [x] Browse by genre, sort albums, and jump to a letter †

# Players and lyrics

35. [x] Favorite songs and fix lyrics from Ambient †
36. [x] Time plain lyrics by tapping once per line †
37. [x] Queue and library on the phone web player (the largest item) †

# Windows and Linux

38. [x] Windows: try again when a cover loads late
39. [x] Windows: use the time that comes with the song position, so it isn't out of date
40. [x] Linux: show local cover art
41. [x] Linux: notice streams that have no length

# Smaller additions

42. [x] Tell people about updates on Android †
43. [x] Choose a time range in Stats †
44. [x] Fade out when the sleep timer ends †
45. [x] Show all shortcuts by pressing ? †

# macOS

46. [x] Follow music sites in Safari, Chrome, Brave and other browsers
47. [x] Visualizers that react to the music
48. [ ] Follow TIDAL's app and Firefox, if macOS gets a public way to do it

# Now playing on any screen

54. [x] Play from Downtify, Navidrome and other Subsonic servers
55. [x] Chat commands, song requests and a list of played songs for streamers
56. [x] Lights: OpenRGB, LIFX, Govee, WLED, Home Assistant, Hue and DIRIGERA
57. [x] TV mode, in a TV's browser or on another display
58. [x] Looks to save and share, with a gallery
59. [ ] Windows Dynamic Lighting (needs a signed Windows package to work in the background)

# Playing with the music

66. [x] Effects, moods, keys 1 to 5 and MIDI controllers
67. [x] Practice mode and karaoke
68. [x] More ways to blend songs, and scratching the vinyl
69. [x] Studio with meters and tools to arrange
70. [x] Glint Jam: listen together with friends
71. [x] For you: Smart DJ, memories, weekly recap, moments and Guess the song
72. [x] Party mode and small surprises
73. [ ] Deploy the website, which Jam needs before anyone can use it
74. [x] Get the new Mac retry workflow onto main, since GitHub only starts it from there

# To try on real devices

49. [ ] macOS: visualizers and browsers with real music, switching headphones, an Intel Mac
50. [ ] Windows and Linux: late covers, song position, local covers, streams without a length
51. [ ] Android: update notice and the new messages
52. [ ] Phone web player and Car Thing: queue and library
53. [ ] Translated lyrics with a real LibreTranslate server
54. [ ] Lights: every kind, and that each goes back to how it was. Govee: that a light that is off stays off
55. [ ] TV mode on a TV with its remote, a Raspberry Pi and a second display
56. [ ] Downtify and Navidrome, including seeking and long sessions
57. [ ] Streamer.bot, and overlays in OBS that pulse with the music
58. [ ] Soloist on a Mac, from download to playing
60. [ ] Jam: two computers, one with Spotify and one with the same song as a file, and the Join button on Discord with another account
61. [ ] Jam on Android with the screen off (it may stop following)
62. [ ] Effects, transitions, scratching and karaoke by ear, with real music and headphones
63. [ ] Studio's meters on Windows, macOS and Linux, and a long session with it open
64. [ ] A MIDI controller
65. [ ] Party mode with real lights and in OBS
75. [ ] The Stage layout on large and high-resolution screens
76. [ ] For you and the new menu on Android, and that sound controls stay hidden while another app plays

# Bugs / small improvements
1. Android: Fix animation lag / stacking when song transitions
1. Android: Try and reduce CPU load as it makes device hot. Maybe related to previous...
1. Better match song lyrics and bpms / keys as it seems to fail for most songs.
1. Have credits display natively in glint like they do for any streaming service
1. Fix hydration application loads white hydrates then applies custom album colors. Same thing opens when opening the player the orignal green colors animate into the album, but those colors were already on the homepage.
1. Fix hard transparency transition on lyrics tab.
1. Fix audio effects causing lyric mismatch.