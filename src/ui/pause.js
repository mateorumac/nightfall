export class Pause {
  constructor(sound) {
    this.sound = sound;
    this.pause = document.getElementById('pause');
    this.resumeBtn = document.getElementById('pause-resume-btn');
    this.menuBtn = document.getElementById('pause-menu-btn');

    this.resumeBtn.addEventListener('mouseenter', () => this.sound?.playHover());
    this.menuBtn.addEventListener('mouseenter', () => this.sound?.playHover());
  }

  onResume(handler) {
    this._resumeHandler = () => {
      this.sound?.playConfirm();
      handler();
    };
    this.resumeBtn.addEventListener('click', this._resumeHandler);
  }

  onMenu(handler) {
    this._menuHandler = () => {
      this.sound?.playConfirm();
      handler();
    };
    this.menuBtn.addEventListener('click', this._menuHandler);
  }

  show() {
    this.pause.hidden = false;
    this.pause.classList.remove('leaving');
  }

  hide() {
    this.pause.hidden = true;
  }

  dispose() {
    if (this._resumeHandler) this.resumeBtn.removeEventListener('click', this._resumeHandler);
    if (this._menuHandler) this.menuBtn.removeEventListener('click', this._menuHandler);
  }
}
