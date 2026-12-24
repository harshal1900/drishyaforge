// Real tools on tiny generated fixtures, for a CI runner or a cloud machine (not part of `npm test`). It writes a few
// small files to a temporary folder and removes them.
//   DRISHYAFORGE_FFMPEG=/usr/bin/ffmpeg node test/media-tools-smoke.mjs ffmpeg
//   node test/media-tools-smoke.mjs pdf        (after `node scripts/addon.mjs install pdf`)
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'df-tools-smoke-'));
const which = process.argv[2];

const ffmpegChecks = async () => {
  const {userFfmpeg, offered} = await import('../engine/media/system-ffmpeg.mjs');
  const {analyseMotion} = await import('../engine/media/motion.mjs');
  const {stabiliseArgs} = await import('../engine/media/vidstab.mjs');
  const {lutArgs, lutSettings, parseCube, writeCube} = await import('../engine/media/lut.mjs');
  const tool = await userFfmpeg();
  assert.ok(tool?.detected, 'set DRISHYAFORGE_FFMPEG to a full ffmpeg');
  console.log(tool.version, offered(tool));

  // Still noise seen through a window that jumps 8 px to the right on frame 5 and back on frame 6.
  const clip = path.join(dir, 'shake.mp4');
  await tool.run(['-v', 'error', '-f', 'lavfi', '-i', 'color=gray:size=352x272:rate=10:duration=1', '-vf', "noise=alls=100:allf=u,eq=contrast=2,crop=320:240:x='if(eq(n,5),24,16)':y=16",
    '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', clip]);
  const motion = await analyseMotion({file: clip, fps: 10, width: 320, height: 240});
  console.log(motion.map((m) => Math.round(m.dx * 320)));
  assert.ok(motion[5].dx < -0.01 && motion[6].dx > 0.01, 'the picture moved left, then right: the sign convention holds');

  const out = path.join(dir, 'steady.mp4');
  for (const args of stabiliseArgs(clip, out, path.join(dir, 'camera.trf'))) await tool.run(args);
  assert.ok(statSync(out).size > 0);

  const corners = [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => [r, g, b])));
  const cubes = {three: {size: 2, dimensions: 3, domain: {min: [0, 0, 0], max: [1, 1, 1]}, values: corners}, one: parseCube('LUT_1D_SIZE 2\n0 0 0\n1 1 1')};
  for (const [name, cube] of Object.entries(cubes)) {
    const file = path.join(dir, `${name}.cube`);
    writeFileSync(file, writeCube(cube));
    for (const strength of [1, 0.5]) {
      const made = path.join(dir, `${name}-${strength}.mp4`);
      await tool.run(lutArgs(clip, made, file, {video: true, settings: lutSettings(cube, {strength})}));
      assert.ok(statSync(made).size > 0);
    }
  }
};

const pdfChecks = async () => {
  const {renderPdfPages} = await import('../engine/media/slide-pages.mjs');
  const {readPresentation} = await import('../engine/intake-slides.mjs');
  const text = 'BT /F1 12 Tf 10 50 Td (Hello slide) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const file = path.join(dir, 'tiny.pdf');
  writeFileSync(file, pdf);
  assert.equal((await readPresentation(file)).slides[0].title, 'Hello slide');
  mkdirSync(path.join(dir, 'pages'));
  const pages = await renderPdfPages(file, path.join(dir, 'pages'), {onWarning: console.log});
  const png = readFileSync(pages[0]);
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 960]);
};

try {
  assert.ok(['ffmpeg', 'pdf'].includes(which), 'say which: ffmpeg or pdf');
  await (which === 'pdf' ? pdfChecks() : ffmpegChecks());
  console.log(`${which}: ok`);
} finally {
  rmSync(dir, {recursive: true, force: true});
}
