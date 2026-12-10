class CoachCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(Math.round(sampleRate * 0.024));
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;

    let read = 0;
    while (read < input.length) {
      const count = Math.min(input.length - read, this.frame.length - this.offset);
      this.frame.set(input.subarray(read, read + count), this.offset);
      this.offset += count;
      read += count;
      if (this.offset === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(Math.round(sampleRate * 0.024));
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("coach-capture", CoachCaptureProcessor);
