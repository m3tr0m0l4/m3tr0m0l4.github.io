(function () {
  'use strict';
  var form = document.getElementById('movieForm');
  var type = document.getElementById('movieType');
  var id = document.getElementById('movieId');
  var season = document.getElementById('movieSeason');
  var episode = document.getElementById('movieEpisode');
  var seasonField = document.getElementById('movieSeasonField');
  var episodeField = document.getElementById('movieEpisodeField');
  var stage = document.getElementById('movieStage');
  var placeholder = document.getElementById('moviePlaceholder');
  var status = document.getElementById('movieStatus');
  var stop = document.getElementById('movieStop');
  var frame = null;

  function syncFields() {
    var tv = type.value === 'tv';
    seasonField.hidden = episodeField.hidden = !tv;
    season.disabled = episode.disabled = !tv;
  }

  function clearPlayer() {
    if (frame) {
      frame.remove();
      frame = null;
    }
    placeholder.hidden = false;
    stop.disabled = true;
    status.textContent = 'idle';
  }

  function validEpisode(value) {
    return /^[1-9][0-9]{0,3}$/.test(value);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var mediaId = id.value.trim();
    var tv = type.value === 'tv';
    if (!/^[1-9][0-9]{0,9}$/.test(mediaId) ||
        (tv && (!validEpisode(season.value) || !validEpisode(episode.value)))) {
      status.textContent = 'enter a valid TMDB id, season and episode.';
      return;
    }
    clearPlayer();
    var path = tv ? '/tv/' + mediaId + '/' + season.value + '/' + episode.value : '/movie/' + mediaId;
    var url = new URL(path, 'https://vidora.ac');
    url.searchParams.set('primaryColor', document.body.classList.contains('dark') ? '8ab4ff' : '1d4ed8');
    url.searchParams.set('autoplay', 'false');
    url.searchParams.set('poster', 'true');
    url.searchParams.set('nextbutton', 'false');
    frame = document.createElement('iframe');
    frame.title = tv ? 'TV show player' : 'Movie player';
    frame.setAttribute('allow', 'fullscreen; autoplay; encrypted-media; picture-in-picture');
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = url.href;
    placeholder.hidden = true;
    stage.appendChild(frame);
    stop.disabled = false;
    status.textContent = 'player opened; use its controls to start playback.';
  });

  type.addEventListener('change', function () {
    clearPlayer();
    syncFields();
  });
  stop.addEventListener('click', clearPlayer);
  document.querySelectorAll('.tabs button').forEach(function (button) {
    button.addEventListener('click', function () {
      if (button.dataset.tab !== 'prototype' && frame) clearPlayer();
    });
  });
  syncFields();
}());
