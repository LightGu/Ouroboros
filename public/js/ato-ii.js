/* Herança · Ato II. A cena e a síntese de áudio vêm da abertura de Pardinho. */
const AtoII = {
  exibidas: new Set(),

  async estreia(usuario) {
    const chave = 'ouroboros.ato-ii.' + usuario.id;
    const iniciar = async () => {
      if (this.exibidas.has(chave) || usuario.user_metadata?.ouroboros_ato_ii) return;
      try { if (localStorage.getItem(chave)) return; } catch {}
      if (!(await Nuvem.estreiaAtoII(usuario.id))) return;
      const estilo = document.createElement('link');
      estilo.rel = 'stylesheet';
      estilo.href = 'css/ato-ii.css';
      const recursos = ['entrada-pardinho', 'pardinho-cinza-rural'].map(nome => {
        const img = new Image();
        img.src = 'img/' + nome + '.png';
        return img.decode();
      });
      await Promise.all(recursos);
      if (App.sessao?.user?.id !== usuario.id) return;
      await this.apresentar(estilo);
      this.exibidas.add(chave);
      try { localStorage.setItem(chave, '1'); } catch {}
      await Nuvem.registrarAtoII();
    };
    if (navigator.locks) return navigator.locks.request(chave, iniciar);
    return iniciar();
  },

  async apresentar(estilo) {
    const janela = document.createElement('dialog');
    janela.setAttribute('aria-label', 'Herança · Ato II');
    janela.style.cssText = 'border:0;padding:0;max-width:none;max-height:none;width:100%;height:100%;background:#020303';
    const painel = document.createElement('div');
    janela.append(painel);
    const raiz = painel.attachShadow({mode:'open'});
    raiz.innerHTML = `<div class="app">
      <section id="scene" class="scene" aria-live="polite">
      <div class="background rural"></div>
      <div class="background town"></div>
      <div class="fog far"></div>
      <div class="fog near"></div>
      <div id="birds" class="birds" aria-hidden="true"></div>

      <div class="title-card">
        <div class="title-wrap">
          <p class="eyebrow">Herança</p>
          <h1 class="act-name">Ato II</h1>
          <p class="deadline">Vocês têm <strong>14 dias</strong></p>
        </div>
      </div>

      <div class="vignette"></div>
      <div class="grain"></div>
      <div class="blackout"></div>
    </section>
      <div class="controls">
        <button id="soundButton" class="control" type="button">Ativar som</button>
        <button id="pular" class="control" type="button">Pular</button>
      </div>
    </div>`;
    const scene = raiz.querySelector('#scene');
    const birdsContainer = raiz.querySelector('#birds');
    const soundButton = raiz.querySelector('#soundButton');
    let audioContext, ambienceGain, soundEnabled = true;
    let violinNodes = [];
    const birdSettings = [
      [17, .46, .82, '1.4s', '7.5s', '0px'],
      [22, .72, .74, '2.1s', '8.3s', '.4px'],
      [15, .31, .62, '3.0s', '6.8s', '.6px'],
      [29, .9, .88, '3.5s', '6.4s', '0px'],
      [35, .5, .68, '4.0s', '8.8s', '.5px'],
      [12, .27, .52, '4.7s', '7.6s', '.8px'],
      [25, .4, .58, '5.2s', '9.2s', '.7px'],
      [19, 1.18, .93, '5.9s', '5.8s', '0px'],
      [31, .36, .5, '6.4s', '8.4s', '1px']
    ];

    function createBirds() {
      birdsContainer.innerHTML = '';
      birdSettings.forEach(([top, scale, opacity, delay, duration, blur]) => {
        const bird = document.createElement('span');
        bird.className = 'bird';
        bird.style.setProperty('--top', `${top}%`);
        bird.style.setProperty('--scale', scale);
        bird.style.setProperty('--opacity', opacity);
        bird.style.setProperty('--delay', delay);
        bird.style.setProperty('--duration', duration);
        bird.style.setProperty('--blur', blur);
        birdsContainer.appendChild(bird);
      });
    }

    function buildAmbience() {
      if (audioContext) return;
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      ambienceGain = audioContext.createGain();
      ambienceGain.gain.value = soundEnabled ? .17 : 0;
      ambienceGain.connect(audioContext.destination);

      const seconds = 3;
      const buffer = audioContext.createBuffer(1, audioContext.sampleRate * seconds, audioContext.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i += 1) {
        const white = Math.random() * 2 - 1;
        last = last * .985 + white * .015;
        data[i] = last * .9;
      }

      const noise = audioContext.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const noiseFilter = audioContext.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.value = 430;
      noise.connect(noiseFilter).connect(ambienceGain);
      noise.start();

      const drone = audioContext.createOscillator();
      const droneGain = audioContext.createGain();
      drone.type = 'sine';
      drone.frequency.value = 42;
      droneGain.gain.value = .035;
      drone.connect(droneGain).connect(ambienceGain);
      drone.start();
    }

    function stopViolinCue() {
      violinNodes.forEach((node) => {
        try { node.stop(); } catch (_) { /* a nota já terminou */ }
        try { node.disconnect(); } catch (_) { /* conexão já encerrada */ }
      });
      violinNodes = [];
    }

    function scheduleBowedNote(frequency, startOffset, duration, intensity = 1) {
      if (!audioContext || !ambienceGain) return;

      const start = audioContext.currentTime + startOffset;
      const end = start + duration;
      const envelope = audioContext.createGain();
      const bodyFilter = audioContext.createBiquadFilter();
      const airFilter = audioContext.createBiquadFilter();

      bodyFilter.type = 'bandpass';
      bodyFilter.frequency.value = 980;
      bodyFilter.Q.value = .72;
      airFilter.type = 'lowpass';
      airFilter.frequency.value = 2600;
      airFilter.Q.value = .6;

      envelope.gain.setValueAtTime(.0001, start);
      envelope.gain.exponentialRampToValueAtTime(.56 * intensity, start + 1.15);
      envelope.gain.linearRampToValueAtTime(.42 * intensity, Math.max(start + 1.2, end - 1.6));
      envelope.gain.exponentialRampToValueAtTime(.0001, end);
      envelope.connect(bodyFilter).connect(airFilter).connect(ambienceGain);

      const fundamental = audioContext.createOscillator();
      const bowTexture = audioContext.createOscillator();
      const fundamentalGain = audioContext.createGain();
      const textureGain = audioContext.createGain();
      const vibrato = audioContext.createOscillator();
      const vibratoDepth = audioContext.createGain();

      fundamental.type = 'sawtooth';
      bowTexture.type = 'triangle';
      fundamental.frequency.setValueAtTime(frequency * .997, start);
      fundamental.frequency.linearRampToValueAtTime(frequency * 1.003, end);
      bowTexture.frequency.setValueAtTime(frequency * 2.01, start);
      bowTexture.frequency.linearRampToValueAtTime(frequency * 1.995, end);
      fundamentalGain.gain.value = .18;
      textureGain.gain.value = .075;

      vibrato.type = 'sine';
      vibrato.frequency.value = 5.15;
      vibratoDepth.gain.value = 8.5;
      vibrato.connect(vibratoDepth);
      vibratoDepth.connect(fundamental.detune);
      vibratoDepth.connect(bowTexture.detune);

      fundamental.connect(fundamentalGain).connect(envelope);
      bowTexture.connect(textureGain).connect(envelope);

      fundamental.start(start);
      bowTexture.start(start);
      vibrato.start(start);
      fundamental.stop(end + .05);
      bowTexture.stop(end + .05);
      vibrato.stop(end + .05);

      violinNodes.push(fundamental, bowTexture, vibrato);
    }

    function playViolinCue() {
      if (!audioContext) return;
      stopViolinCue();

      // Frase lenta e desconfortável: campo, chegada à cidade e revelação do título.
      scheduleBowedNote(293.66, 1.2, 7.2, .72);  // Ré
      scheduleBowedNote(415.30, 7.4, 7.5, .66);  // Lá bemol: intervalo inquietante
      scheduleBowedNote(329.63, 13.8, 8.4, .8);  // Mi, sustentado até o aviso dos 14 dias
    }

    function setSound(enabled) {
      soundEnabled = enabled;
      soundButton.textContent = `Som: ${enabled ? 'ligado' : 'desligado'}`;
      if (ambienceGain && audioContext) {
        ambienceGain.gain.cancelScheduledValues(audioContext.currentTime);
        ambienceGain.gain.linearRampToValueAtTime(enabled ? .17 : 0, audioContext.currentTime + .25);
      }
    }


    const pronto = new Promise((ok, erro) => {
      estilo.onload = ok;
      estilo.onerror = () => erro(new Error('Falha ao carregar a abertura'));
    });
    raiz.append(estilo);
    document.body.append(janela);
    try { await pronto; } catch (e) { janela.remove(); throw e; }
    let fim;
    janela.addEventListener('close', () => {
      clearTimeout(fim);
      stopViolinCue();
      audioContext?.close().catch(() => {});
      janela.remove();
    }, {once:true});
    raiz.querySelector('#pular').onclick = () => janela.close();
    soundButton.onclick = async () => {
      if (!audioContext) return;
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
        setSound(true);
      } else setSound(!soundEnabled);
    };
    janela.showModal();
    createBirds();
    scene.classList.add('playing');
    fim = setTimeout(() => janela.close(), 24000);
    try {
      buildAmbience();
      playViolinCue();
      if (audioContext.state === 'running') setSound(true);
    } catch { soundButton.hidden = true; }
  }
};
