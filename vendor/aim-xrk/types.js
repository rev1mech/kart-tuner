// Public and internal data types.
/** Growable byte buffer. */
export class ByteVec {
    buf = new Uint8Array(1024);
    len = 0;
    ensure(extra) {
        if (this.len + extra <= this.buf.length)
            return;
        let cap = this.buf.length * 2;
        while (cap < this.len + extra)
            cap *= 2;
        const next = new Uint8Array(cap);
        next.set(this.buf.subarray(0, this.len));
        this.buf = next;
    }
    appendRange(src, start, end) {
        const n = end - start;
        this.ensure(n);
        this.buf.set(src.subarray(start, end), this.len);
        this.len += n;
    }
    pushByte(b) {
        this.ensure(1);
        this.buf[this.len++] = b;
    }
    view() {
        return this.buf.subarray(0, this.len);
    }
}
/** Growable int32 vector (for M-message timecodes). */
export class IntVec {
    buf = new Int32Array(256);
    len = 0;
    push(v) {
        if (this.len === this.buf.length) {
            const next = new Int32Array(this.buf.length * 2);
            next.set(this.buf);
            this.buf = next;
        }
        this.buf[this.len++] = v;
    }
    view() {
        return this.buf.subarray(0, this.len);
    }
}
export function newAccum() {
    return {
        lastTimecode: -1,
        addHelper: 1,
        Mms: 0,
        data: new ByteVec(),
        timecodes: new IntVec(),
    };
}
