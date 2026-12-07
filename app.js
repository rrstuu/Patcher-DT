(function(){
  "use strict";
  try{var P=window.Capacitor&&Capacitor.Plugins;if(P&&P.StatusBar){P.StatusBar.setBackgroundColor({color:"#0a0f1a"});P.StatusBar.setStyle({style:"DARK"})}}catch(e){}
  var $ = function(id){return document.getElementById(id)};
  var ALIGN = 0x800;
  var img = null;          // {file, n, ents:[{o,s}], headerEnd, trailerOff, lastOff}
  var items = [];          // {file, idx, use, status, ok}
  var resultUrl = null;
  var APP = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  function fmt(n){
    if(n==null) return "-";
    if(n < 1024) return n + " B";
    if(n < 1048576) return (n/1024).toFixed(1).replace(".", ",") + " KB";
    return (n/1048576).toFixed(1).replace(".", ",") + " MB";
  }
  function esc(s){
    var d=document.createElement("div"); d.textContent=s; return d.innerHTML;
  }
  function b64ToBuf(s){ var bin = atob(s), u = new Uint8Array(bin.length); for(var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  /* File yang dipilih lewat pemilih file Android: isinya tidak dibaca ke JavaScript, hanya dirujuk lewat URI */
  function NativeFile(uri, name, size){ this.uri = uri; this.name = name; this.size = size; this.nat = true; }
  NativeFile.prototype.slice = function(a, b){
    var self = this;
    a = Math.max(0, a || 0); b = (b === undefined) ? self.size : Math.min(b, self.size);
    var len = Math.max(0, b - a);
    return {nat:true, o:a, l:len, size:len, arrayBuffer: async function(){
      var r = await Capacitor.Plugins.DatFiles.readRange({uri:self.uri, offset:a, length:len});
      return b64ToBuf(r.data);
    }};
  };
  function readSlice(file, a, b){
    return file.slice(a,b).arrayBuffer();
  }

  /* ---------- baca dt06.img ---------- */
  var fh = null, FS = false, overOK = false;
  function writeTo(h, blob){
    return h.createWritable().then(async function(w){
      try{ await w.write(blob); await w.close(); }
      catch(e){ try{ await w.abort(); }catch(_){} throw e; }
    });
  }
  function setupSave(){
    $("pickTxt").textContent = "Buka File IMG";
    $("fsNote").textContent = FS
      ? "Tombol di atas langsung mengubah file .img Anda. Simpan salinan file aslinya dulu."
      : (APP ? "Hasil disimpan sebagai file baru di Documents/DT-Patcher. File asli tidak diubah." : "Hasil akan diunduh sebagai file baru. File asli tidak diubah.");
    if(img) refresh();
  }
  $("imgInput").addEventListener("change", function(e){ fh = null; setupSave(); loadImg(e.target.files[0]); });
  var NATIVE_PICK = APP && Capacitor.Plugins.DatFiles && typeof Capacitor.Plugins.DatFiles.pickImage === "function";
  $("pickLbl").addEventListener("click", async function(e){
    if(!NATIVE_PICK) return;
    e.preventDefault();
    try{
      var r = await Capacitor.Plugins.DatFiles.pickImage();
      if(!r || r.canceled) return;
      fh = null; setupSave();
      loadImg(new NativeFile(r.uri, r.name, r.size));
    }catch(err){
      var info = $("imgInfo"); info.hidden = false; info.className = "info bad";
      info.textContent = "File .img tidak bisa dibuka. " + (err && err.message || err);
    }
  });
  /* Baca tabel isi image AFS. Dipakai oleh Patcher dan Unpack, masing-masing dengan file IMG-nya sendiri. */
  async function parseAfs(f){
    var head = new DataView(await readSlice(f,0,8));
    var magic = String.fromCharCode(head.getUint8(0),head.getUint8(1),head.getUint8(2));
    if(magic !== "AFS" || head.getUint8(3) !== 0) throw new Error("Ini bukan file game yang benar. Pilih file .img yang asli.");
    var n = head.getUint32(4,true);
    if(n < 1 || n > 100000) throw new Error("Isi file .img tidak wajar: " + n);
    var tocEnd = 8 + 8*n + 8;
    var toc = new DataView(await readSlice(f,0,tocEnd));
    var ents = [];
    for(var i=0;i<n;i++) ents.push({o:toc.getUint32(8+8*i,true), s:toc.getUint32(12+8*i,true)});
    var headerEnd = ents[0].o;
    if(headerEnd < tocEnd) throw new Error("File .img ini rusak atau tidak lengkap.");
    return {file:f, n:n, ents:ents, headerEnd:headerEnd, trailerOff:toc.getUint32(8+8*n,true)};
  }

  async function loadImg(f){
    var info = $("imgInfo");
    img = null; refresh();
    if(!f){ info.hidden = true; return; }
    info.hidden = false;
    try{
      img = await parseAfs(f);
      info.className = "info ok";
      info.textContent = f.name + " \u2022 " + fmt(f.size) + " \u2022 berisi " + img.n.toLocaleString("id-ID") + " file" + (fh ? " \u2022 akan disimpan langsung ke file ini" : "");
    }catch(err){
      info.className = "info bad";
      info.textContent = "File .img tidak bisa dibaca. " + err.message;
    }
    refresh();
  }

  /* Cek berkas ADX (audio CRI): awalan 0x8000 dan tulisan "(c)CRI" tepat sebelum nama/ukuran bagian header */
  async function readAdx(f, b){
    if(b[0] !== 0x80 || b[1] !== 0x00) return null;
    var co = (b[2] << 8) | b[3];
    if(co < 6 || co + 4 > f.size) return null;
    var tag = new Uint8Array(await readSlice(f, co - 2, co + 4));
    if(String.fromCharCode.apply(null, tag) !== "(c)CRI") return null;
    var ch = b[7], rate = ((b[8] << 24) | (b[9] << 16) | (b[10] << 8) | b[11]) >>> 0;
    var smp = ((b[12] << 24) | (b[13] << 16) | (b[14] << 8) | b[15]) >>> 0;
    var txt = "ADX";
    if(rate) txt += " " + (rate / 1000).toString().replace(".", ",") + " kHz";
    txt += ch === 1 ? ", mono" : (ch === 2 ? ", stereo" : ", " + ch + " kanal");
    if(rate && smp) txt += ", " + (smp / rate).toFixed(1).replace(".", ",") + " dtk";
    return txt;
  }

  /* ---------- baca file pengganti (.bin / .adx) ---------- */
  $("binInput").addEventListener("change", async function(e){
    var files = Array.prototype.slice.call(e.target.files);
    var info = $("binInfo");
    items = [];
    if(!files.length){ info.hidden = true; refresh(); return; }
    info.hidden = false;
    info.className = "info";
    info.textContent = files.length + " file pengganti dipilih.";
    for(var k=0;k<files.length;k++){
      var f = files[k];
      var m = f.name.match(/unnamed[\s_-]*(\d+)/i) || f.name.match(/(\d+)/);
      var it = {file:f, idx: m ? parseInt(m[1],10) : -1, use:true, wesys:false, adx:null, order:k};
      try{
        var b = new Uint8Array(await readSlice(f,0,16));
        it.wesys = String.fromCharCode(b[3],b[4],b[5],b[6],b[7]) === "WESYS";
        if(!it.wesys) it.adx = await readAdx(f, b);
      }catch(_){}
      items.push(it);
    }
    resolveDuplicates();
    refresh();
  });

  // untuk nomor entri yang sama, pakai file yang terbaru diubah
  function resolveDuplicates(){
    var groups = {};
    items.forEach(function(it){
      (groups[it.idx] = groups[it.idx] || []).push(it);
    });
    Object.keys(groups).forEach(function(key){
      var g = groups[key];
      if(g.length < 2) return;
      g.sort(function(a,b){
        return (b.file.lastModified - a.file.lastModified) || (b.order - a.order);
      });
      g.forEach(function(it,i){ it.use = (i === 0); });
    });
  }

  /* ---------- tampilan daftar ---------- */
  function refresh(){
    var rows = $("rows");
    rows.innerHTML = "";
    $("listSec").hidden = !items.length;
    $("buildSec").hidden = !(items.length && img);

    var counts = {};
    items.forEach(function(it){ if(it.use) counts[it.idx] = (counts[it.idx]||0)+1; });
    var dupIdx = Object.keys(counts).filter(function(k){return counts[k]>1});

    items.forEach(function(it,pos){
      var tr = document.createElement("tr");
      var inRange = img ? (it.idx >= 0 && it.idx < img.n) : it.idx >= 0;
      var dup = it.use && counts[it.idx] > 1;
      var otherSame = items.some(function(o){return o!==it && o.idx===it.idx});
      if(dup || otherSame) tr.className = "row-warn";

      var td1 = document.createElement("td");
      var cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = it.use;
      cb.setAttribute("aria-label","Pakai "+it.file.name);
      cb.addEventListener("change", function(){
        it.use = cb.checked;
        if(it.use){
          // satu entri hanya boleh diisi satu file
          items.forEach(function(o){ if(o!==it && o.idx===it.idx) o.use = false; });
        }
        refresh();
      });
      td1.appendChild(cb); tr.appendChild(td1);

      var td2 = document.createElement("td");
      td2.className = "name"; td2.textContent = it.file.name; tr.appendChild(td2);

      var td3 = document.createElement("td");
      var num = document.createElement("input");
      num.type = "number"; num.min = 0; num.value = it.idx;
      num.setAttribute("aria-label","Nomor tujuan untuk "+it.file.name);
      num.addEventListener("change", function(){
        var v = parseInt(num.value,10);
        it.idx = isNaN(v) ? -1 : v;
        refresh();
      });
      td3.appendChild(num); tr.appendChild(td3);

      var oldS = (img && inRange) ? (img.ents[it.idx].s === 0 ? "kosong" : fmt(img.ents[it.idx].s)) : "-";
      var st = [];
      if(!inRange && img) st.push('<span class="bad">Nomor tidak ada</span>');
      else if(it.wesys) st.push('<span class="ok">Format sesuai</span>');
      else if(it.adx) st.push('<span class="ok">Format ADX sesuai (' + it.adx.replace(/^ADX,? ?/, "") + ')</span>');
      else st.push('<span class="bad">Format tidak sesuai</span>');
      if(!it.use) st.push("tidak dipakai");
      var sub = document.createElement("div"); sub.className = "sub";
      sub.innerHTML = fmt(it.file.size) + " (lama: " + oldS + ") \u2022 " + st.join(" \u2022 ");
      td2.appendChild(sub);
      rows.appendChild(tr);
    });

    var note = $("dupNote");
    var anyDupGroup = items.some(function(it){
      return items.some(function(o){return o!==it && o.idx===it.idx});
    });
    if(anyDupGroup){
      note.hidden = false;
      note.textContent = "Ada file dengan nomor yang sama. Hanya satu yang boleh dipakai. Yang dipilih otomatis adalah yang paling baru. Centang file lain kalau mau menggantinya.";
    } else if(dupIdx.length){
      note.hidden = false;
    } else note.hidden = true;

    var usable = items.filter(function(it){
      return it.use && img && it.idx >= 0 && it.idx < img.n;
    });
    var bad = dupIdx.length > 0;
    $("buildBtn").disabled = !(img && usable.length && !bad);
    $("buildBtn").textContent = img ? (fh ? "Simpan ke " + img.file.name : "Buat " + img.file.name + " baru") : "Buat image baru";
    $("buildHint").textContent = usable.length
      ? usable.length + " file akan mengganti nomor: " + usable.map(function(it){return it.idx}).sort(function(a,b){return a-b}).join(", ") + "."
      : "Belum ada file yang bisa dipakai. Cek nomor dan centang di daftar.";
    clearResult();
    ui();
  }

  function clearResult(){
    $("result").hidden = true; $("result").innerHTML = "";
    $("bar").hidden = true;
    if(resultUrl){ URL.revokeObjectURL(resultUrl); resultUrl = null; }
  }

  /* ---------- bangun arsip ---------- */
  $("buildBtn").addEventListener("click", async function(){
    var btn = $("buildBtn");
    btn.disabled = true;
    var bar = $("bar"), fill = $("barFill");
    bar.hidden = false; fill.style.width = "0%";
    var res = $("result"); res.hidden = true;
    try{
      var repl = {};
      items.forEach(function(it){
        if(it.use && it.idx >= 0 && it.idx < img.n) repl[it.idx] = it.file;
      });

      var headerBuf = new Uint8Array(await readSlice(img.file, 0, img.headerEnd));
      var dv = new DataView(headerBuf.buffer);
      var parts = [headerBuf];
      var NI = !!img.file.nat, plan = [], patchParts = [], patchPos = 0;
      if(NI){ patchParts.push(headerBuf); plan.push({k:"p", o:0, l:headerBuf.length}); patchPos = headerBuf.length; }
      var zeros = new Uint8Array(ALIGN);
      var pos = img.headerEnd;
      var lastNewOff = pos;
      var posAt = new Array(img.n);   // posisi tiap entri di susunan baru
      var mapOff = {};                // offset lama -> offset baru (entri berisi)

      for(var i=0;i<img.n;i++){
        var e = img.ents[i];
        var src = repl[i] ? repl[i] : img.file.slice(e.o, e.o + e.s);
        var size = src.size;
        posAt[i] = pos;
        if(size && e.s) mapOff[e.o] = pos;
        dv.setUint32(8+8*i, pos, true);
        dv.setUint32(12+8*i, size, true);
        if(i === img.n-1) lastNewOff = pos;
        if(size){
          parts.push(src);
          if(NI){
            if(src.nat) plan.push({k:"i", o:src.o, l:size});
            else { plan.push({k:"p", o:patchPos, l:size}); patchParts.push(src); patchPos += size; }
          }
        }
        pos += size;
        var pad = (ALIGN - (pos % ALIGN)) % ALIGN;
        if(pad){ parts.push(zeros.subarray(0,pad)); pos += pad; if(NI) plan.push({k:"z", l:pad}); }
        if(i % 50 === 0){
          fill.style.width = Math.round(i/img.n*100) + "%";
          await new Promise(function(r){setTimeout(r,0)});
        }
      }
      // entri kosong yang tidak diganti: ikuti entri yang ditunjuk aslinya (bukan sekadar urutan)
      for(var j=0;j<img.n;j++){
        var ej = img.ents[j];
        if(ej.s === 0 && !repl[j]){
          var mo = mapOff[ej.o];
          dv.setUint32(8+8*j, (mo !== undefined) ? mo : posAt[j], true);
        }
      }
      // penunjuk setelah tabel: ikut bergeser jika aslinya menunjuk entri terakhir
      var lastOrig = img.ents[img.n-1].o;
      if(img.trailerOff === lastOrig){
        dv.setUint32(8+8*img.n, lastNewOff, true);
      }

      fill.style.width = "100%";
      var blob = NI ? {size:pos} : new Blob(parts, {type:"application/octet-stream"});
      var keys = Object.keys(repl).map(Number).sort(function(a,b){return a-b});
      if(NI){
        var D3 = Capacitor.Plugins.DatFiles, acc3 = await D3.access();
        if(!acc3.granted){
          if(confirm("Aplikasi butuh izin 'Akses semua file' supaya bisa menyimpan hasil di Documents/DT-Patcher. Buka pengaturan sekarang?")) await D3.requestAccess();
          throw new Error("Izin belum aktif. Nyalakan izin itu, kembali ke aplikasi, lalu tekan tombol Buat lagi.");
        }
        var nm2 = img.file.name, tmp2 = ".tmp-" + nm2, pt2 = ".tmp-patch-" + nm2, kept2 = "", t1 = Date.now();
        var pb = new Blob(patchParts), PN = pb.size, CH2 = 6*1048576;
        var rd2 = function(o){
          return new Promise(function(ok, no){
            var r = new FileReader();
            r.onload = function(){ var s = r.result; ok(s.slice(s.indexOf(",") + 1)); };
            r.onerror = function(){ no(r.error || new Error("Gagal membaca data")); };
            r.readAsDataURL(pb.slice(o, o + CH2));
          });
        };
        fill.style.width = "0%";
        if(!PN) await D3.write({path:pt2, data:"", append:false});
        var nx = PN ? rd2(0) : null;
        for(var o3 = 0; o3 < PN; o3 += CH2){
          var dt = await nx, o4 = o3 + CH2;
          nx = o4 < PN ? rd2(o4) : null;
          await D3.write({path:pt2, data:dt, append:o3 > 0});
          fill.style.width = Math.round(Math.min(o4, PN) / PN * 20) + "%";
        }
        var hd = await D3.addListener("progress", function(ev){ fill.style.width = Math.round(20 + ev.p * 0.8) + "%"; });
        try{
          await D3.assemble({uri:img.file.uri, patch:pt2, out:tmp2, segments:plan});
        } finally {
          try{ hd.remove(); }catch(e){}
          try{ await D3.remove({path:pt2}); }catch(e){}
        }
        if((await D3.stat({path:nm2})).exists){
          var d5 = new Date(), p5 = function(v){return String(v).padStart(2,"0")};
          kept2 = nm2.replace(/(\.[^.]*)?$/, function(x){return "_" + d5.getFullYear() + p5(d5.getMonth()+1) + p5(d5.getDate()) + "-" + p5(d5.getHours()) + p5(d5.getMinutes()) + p5(d5.getSeconds()) + (x||"")});
          await D3.rename({from:nm2, to:kept2});
        }
        await D3.rename({from:tmp2, to:nm2});
        fill.style.width = "100%";
        res.innerHTML = '<p class="ok"><b>Tersimpan</b> di Documents/DT-Patcher/' + esc(nm2) + " (" + fmt(pos) + ", " + ((Date.now() - t1) / 1000).toFixed(1).replace(".", ",") + " dtk). " + keys.length + " file diganti.</p>" + (kept2 ? '<p class="small">File lama dengan nama yang sama disimpan sebagai ' + esc(kept2) + ".</p>" : "");
        res.hidden = false; btn.disabled = false;
        addReset();
        return;
      }
      if(fh){
        if(!overOK){
          if(!confirm("File " + img.file.name + " akan ditimpa dan tidak bisa dikembalikan. Lanjutkan?")){
            btn.disabled = false; bar.hidden = true; return;
          }
          overOK = true;
        }
        var perm = await fh.requestPermission({mode:"readwrite"});
        if(perm !== "granted") throw new Error("Izin menulis ke file ditolak.");
        await writeTo(fh, blob);
        var nm = img.file.name, sz = blob.size;
        items = []; $("binInput").value = ""; $("binInfo").hidden = true;
        await loadImg(await fh.getFile());
        res.innerHTML = '<p class="ok"><b>Tersimpan</b> langsung ke ' + esc(nm) + " (" + fmt(sz) + "). " + keys.length + " file diganti. Silakan pilih file pengganti berikutnya.</p>";
        res.hidden = false;
        return;
      }
      if(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()){
        var D = Capacitor.Plugins.DatFiles, acc = await D.access();
        if(!acc.granted){
          if(confirm("Aplikasi butuh izin 'Akses semua file' supaya bisa menyimpan hasil di Documents/DT-Patcher. Buka pengaturan sekarang?")) await D.requestAccess();
          throw new Error("Izin belum aktif. Nyalakan izin itu, kembali ke aplikasi, lalu tekan tombol Buat lagi.");
        }
        var CH = 6*1048576, n = blob.size, path = img.file.name, tmp = ".tmp-" + path, kept = "", t0 = Date.now();
        var rd = function(o){
          return new Promise(function(ok, no){
            var r = new FileReader();
            r.onload = function(){ var s = r.result; ok(s.slice(s.indexOf(",") + 1)); };
            r.onerror = function(){ no(r.error || new Error("Gagal membaca data")); };
            r.readAsDataURL(blob.slice(o, o + CH));
          });
        };
        fill.style.width = "0%";
        if(!n) await D.write({path:tmp, data:"", append:false});
        var next = n ? rd(0) : null;
        for(var o = 0; o < n; o += CH){
          var data = await next, o2 = o + CH;
          next = o2 < n ? rd(o2) : null;
          await D.write({path:tmp, data:data, append:o > 0});
          fill.style.width = Math.round(Math.min(o2, n) / n * 100) + "%";
        }
        if((await D.stat({path:path})).exists){
          var d = new Date(), p2 = function(v){return String(v).padStart(2,"0")};
          kept = path.replace(/(\.[^.]*)?$/, function(x){return "_" + d.getFullYear() + p2(d.getMonth()+1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + (x||"")});
          await D.rename({from:path, to:kept});
        }
        await D.rename({from:tmp, to:path});
        fill.style.width = "100%";
        res.innerHTML = '<p class="ok"><b>Tersimpan</b> di Documents/DT-Patcher/' + esc(img.file.name) + " (" + fmt(blob.size) + ", " + ((Date.now() - t0) / 1000).toFixed(1).replace(".", ",") + " dtk). " + keys.length + " file diganti.</p>" + (kept ? '<p class="small">File lama dengan nama yang sama disimpan sebagai ' + esc(kept) + ".</p>" : "");
        res.hidden = false; btn.disabled = false;
        addReset();
        return;
      }
      resultUrl = URL.createObjectURL(blob);
      res.innerHTML =
        '<p class="ok"><b>Selesai.</b> Ukuran ' + fmt(blob.size) + ". " + keys.length + " file diganti.</p>" +
        '<a id="dl" href="' + resultUrl + '" download="' + esc(img.file.name) + '">Simpan ' + esc(img.file.name) + '</a>' +
        '<p class="small">Kalau unduhan tidak mulai, tekan dan tahan tombol di atas, lalu pilih simpan.</p>' +
        (window.showSaveFilePicker ? '<button type="button" class="go" id="saveAs" style="margin-top:10px">Simpan sebagai...</button>' : '');
      res.hidden = false;
      addReset();
      if(window.showSaveFilePicker) $("saveAs").addEventListener("click", async function(){
        try{
          var h = await window.showSaveFilePicker({suggestedName: img.file.name});
          await writeTo(h, blob);
          $("saveAs").textContent = "Tersimpan di lokasi pilihan Anda";
        }catch(err){ if(err && err.name !== "AbortError") alert("Gagal menyimpan: " + err.message); }
      });
    }catch(err){
      res.innerHTML = '<p class="bad">Gagal membuat file: ' + esc(err.message) + '</p>';
      res.hidden = false;
    }
    btn.disabled = false;
  });
  /* ---------- tampilan: langkah, izin, lembar progres ---------- */
  document.addEventListener("contextmenu", function(e){ e.preventDefault(); });
  document.addEventListener("selectstart", function(e){ if(!/^(INPUT|TEXTAREA)$/.test(e.target.nodeName || (e.target.parentNode && e.target.parentNode.nodeName) || "")) e.preventDefault(); });
  var step = 1, lastImg = null;
  var mode = "patch", U = {img:null, rows:[], q:"", shown:100, tab:"isi", mq:"", msec:null};
  function go(n){
    if(n >= 2 && !img) n = 1;
    if(n >= 3 && !(items.length && img)) n = 2;
    step = n; document.body.setAttribute("data-step", n);
    ui();
  }
  function resetAll(){
    img = null; items = []; fh = null; overOK = false;
    $("imgInput").value = ""; $("binInput").value = "";
    $("imgInfo").hidden = true; $("binInfo").hidden = true;
    refresh(); setupSave(); go(1);
    window.scrollTo(0, 0);
  }
  function addReset(){
    var b = document.createElement("button");
    b.type = "button"; b.className = "go"; b.id = "resetBtn"; b.textContent = "Kembali ke menu awal";
    b.addEventListener("click", resetAll);
    $("result").appendChild(b);
  }
  function ui(){
    var okImg = !!img, okBin = items.length > 0;
    if(!okImg && step > 1){ step = 1; document.body.setAttribute("data-step", 1); }
    $("fName").textContent = okImg ? img.file.name : "Belum ada file";
    $("fMeta").textContent = okImg ? fmt(img.file.size) + " \u00b7 " + img.n.toLocaleString("id-ID") + " entri" : "Pilih file .img yang asli";
    $("subName").textContent = "by rrstu" + (okImg ? " \u00b7 " + img.file.name : "");
    $("pickTxt").textContent = okImg ? "Ganti" : "Buka File IMG";
    $("binMeta").textContent = okBin ? items.length + " file dipilih" : "Belum ada file dipilih";
    $("toPatch").disabled = !(okImg && okBin);
    $("p3empty").hidden = !$("buildSec").hidden;
    document.querySelectorAll(".pill").forEach(function(p){
      var s = +p.dataset.s;
      p.disabled = s < step || (s === 2 && !okImg) || (s === 3 && !(okImg && okBin));
      p.classList.toggle("on", s === step);
      p.classList.toggle("done", s < step);
    });
    if(img !== lastImg){ lastImg = img; if(img && step === 1) go(2); }
  }
  document.querySelectorAll(".pill").forEach(function(p){ p.addEventListener("click", function(){ go(+p.dataset.s); }); });
  $("toPatch").addEventListener("click", function(){ go(3); });

  var sh = $("sheet"), phase = 1, lastP = 0;
  function sheetUpdate(){
    var show = !$("bar").hidden && $("result").hidden;
    sh.hidden = !show;
    if(!show){ phase = 1; lastP = 0; return; }
    var p = parseInt($("barFill").style.width) || 0;
    if(p < lastP - 40) phase = 2;
    lastP = p;
    $("shT").textContent = "Menulis " + (img ? img.file.name : "file");
    $("shS").textContent = phase === 1 ? "Membangun arsip baru" : "Menyimpan ke Documents/DT-Patcher";
    $("shP").textContent = p + "%"; $("shBar").style.width = p + "%";
  }
  var mo = new MutationObserver(sheetUpdate);
  mo.observe($("bar"), {attributes:true, attributeFilter:["hidden"]});
  mo.observe($("result"), {attributes:true, attributeFilter:["hidden"]});
  mo.observe($("barFill"), {attributes:true, attributeFilter:["style"]});

  /* ---------- Unpack IMG: file IMG sendiri (terpisah dari Patcher) + peta isi (maps.txt) ---------- */
  var MAPS = null;
  function showU(msg, bad){ var e = $("uInfo"); e.hidden = false; e.className = "info" + (bad ? " bad" : ""); e.textContent = msg; }
  function snack(msg, bad){
    var e = $("snack"); e.textContent = msg; e.className = "snack show" + (bad ? " bad" : "");
    clearTimeout(snack.t); snack.t = setTimeout(function(){ e.className = "snack"; }, 3200);
  }
  function setMode(m){
    mode = m; document.body.setAttribute("data-mode", m);
    $("modeBtn").classList.toggle("on", m === "unpack");
    window.scrollTo(0, 0);
    uiUnpack();
  }
  $("modeBtn").addEventListener("click", function(){ setMode(mode === "unpack" ? "patch" : "unpack"); });
  $("uBack").addEventListener("click", function(){ setMode("patch"); });

  /* ----- peta (maps.txt) ----- */
  function parseMaps(t){
    var secs = [], cur = null;
    t.split(/\r?\n/).forEach(function(raw){
      var s = raw.trim(), m;
      if(!s) return;
      if(/^-{5,}$/.test(s)){ cur = null; return; }
      if((m = /^\*\s*([^\s(]+)\s*(?:\((.*)\))?\s*$/.exec(s))){ cur = {name:m[1], desc:m[2] || "", items:[]}; secs.push(cur); return; }
      if(!cur) return;
      if((m = /^(\d+)(?:\.bin)?\s*(?:(?:-|to|till)\s*(\d+)(?:\.bin)?)?\s*:\s*(.*)$/i.exec(s))){ cur.items.push({k:"n", a:+m[1], b:m[2] ? +m[2] : +m[1], d:m[3]}); return; }
      if((m = /^(\d+)\s*\/\s*(\d+)\s*:\s*(.*)$/.exec(s))){ cur.items.push({k:"n2", a:+m[1], b:+m[2], d:m[3]}); return; }
      if((m = /^([^:]+?):\s*(\d+)\s*(?:-|to|till)\s*(\d+)\s*$/i.exec(s))){ cur.items.push({k:"n", a:+m[2], b:+m[3], d:m[1].trim()}); return; }
      if(s.indexOf(":") < 0){ cur.items.push({k:"h", d:s}); return; }
      cur.items.push({k:"t", d:s});
    });
    return secs;
  }
  async function loadMaps(){
    if(MAPS) return MAPS;
    try{ var r = await fetch("maps.txt"); if(!r.ok) throw 0; MAPS = parseMaps(await r.text()); }
    catch(e){ MAPS = []; }
    return MAPS;
  }
  function mapIndex(name){
    var n = name.toLowerCase();
    for(var i = 0; i < (MAPS || []).length; i++){
      var s = MAPS[i].name.toLowerCase();
      if(s === n) return i;
      if(/_x\.img$/.test(s) && /\.img$/.test(n) && n.indexOf(s.replace(/_x\.img$/, "_")) === 0) return i;
    }
    return -1;
  }
  function applyLabels(){
    U.rows.forEach(function(r){ r.lbl = ""; });
    var si = U.img ? mapIndex(U.img.file.name) : -1;
    if(si < 0) return;
    var items = MAPS[si].items;
    items.forEach(function(it){ if(it.k === "n" && it.b > it.a) for(var i = it.a; i <= it.b && i < U.rows.length; i++) U.rows[i].lbl = it.d; });
    items.forEach(function(it){
      if(it.k === "n" && it.b === it.a && U.rows[it.a]) U.rows[it.a].lbl = it.d;
      if(it.k === "n2"){ if(U.rows[it.a]) U.rows[it.a].lbl = it.d; if(U.rows[it.b]) U.rows[it.b].lbl = it.d; }
    });
  }

  /* ----- isi image ----- */
  function classify(b, size){
    if(size === 0) return {t:"kosong", ext:"bin"};
    if(size >= 8 && String.fromCharCode(b[3], b[4], b[5], b[6], b[7]) === "WESYS") return {t:"WESYS", ext:"bin"};
    if(size >= 0x30 && b[0] === 0x80 && b[1] === 0){
      var co = (b[2] << 8) | b[3];
      if(co >= 6 && co + 4 <= b.length && String.fromCharCode.apply(null, b.subarray(co - 2, co + 4)) === "(c)CRI") return {t:"ADX", ext:"adx"};
    }
    if(size >= 4 && b[0] === 0x41 && b[1] === 0x46 && b[2] === 0x53 && b[3] === 0) return {t:"AFS", ext:"afs"};
    return {t:"Lain", ext:"bin"};
  }
  function uBase(){ return (U.img.file.name.replace(/\.[^.]*$/, "") || "image").replace(/[^A-Za-z0-9._ -]/g, "_"); }
  async function loadHeads(im){
    var D = Capacitor.Plugins.DatFiles, L = 48;
    var items = im.ents.map(function(e){ return {o:e.o, l:Math.min(e.s, L)}; });
    var r = await D.readHeads({uri:im.file.uri, items:items, len:L});
    var buf = new Uint8Array(b64ToBuf(r.data)), rows = [];
    for(var i = 0; i < im.ents.length; i++){
      var e = im.ents[i], c = classify(buf.subarray(i * L, i * L + L), e.s);
      rows.push({i:i, o:e.o, s:e.s, t:c.t, lbl:"", name:"unnamed_" + i + "." + c.ext});
    }
    return rows;
  }
  function uSummary(){
    var cnt = {};
    U.rows.forEach(function(r){ cnt[r.t] = (cnt[r.t] || 0) + 1; });
    $("uSum").textContent = U.rows.length.toLocaleString("id-ID") + " file" + Object.keys(cnt).map(function(k){ return " \u2022 " + k + " " + cnt[k].toLocaleString("id-ID"); }).join("");
  }
  function uRender(){
    var q = U.q.trim().toLowerCase();
    var list = q ? U.rows.filter(function(r){ return (String(r.i) + " " + r.t + " " + r.lbl).toLowerCase().indexOf(q) >= 0; }) : U.rows;
    var n = Math.min(list.length, U.shown), html = "";
    for(var k = 0; k < n; k++){
      var r = list[k];
      html += '<div class="urow"><div class="un">#' + r.i + '</div><div class="ux"><b>' + r.name + '</b><small>' + fmt(r.s) + ' \u2022 ' + r.t + (r.lbl ? ' \u2022 ' + esc(r.lbl) : '') + '</small></div><button type="button" class="ub" data-i="' + r.i + '">Ekspor</button></div>';
    }
    $("uList").innerHTML = html || '<p class="empty">Tidak ada yang cocok.</p>';
    $("uMore").hidden = list.length <= n;
  }
  async function uiUnpack(){
    if(mode !== "unpack") return;
    var im = U.img, ok = !!im;
    $("uName").textContent = ok ? im.file.name : "Belum ada file";
    $("uMeta").textContent = ok ? fmt(im.file.size) + " \u00b7 berisi " + im.n.toLocaleString("id-ID") + " file" : "Buka file IMG untuk melihat isinya";
    $("uPickTxt").textContent = ok ? "Ganti" : "Buka File IMG";
    $("uBody").hidden = !ok;
    $("uResult").hidden = true;
    if(U.tab === "maps") await showMaps();
  }
  async function openU(f){
    $("uInfo").hidden = true; $("uResult").hidden = true;
    U.img = null; U.rows = []; U.q = ""; U.shown = 100; $("uQ").value = "";
    try{
      var im = await parseAfs(f);
      U.img = im; uiUnpack();
      $("uSum").textContent = "Membaca isi image...";
      $("uList").innerHTML = "";
      if(!im.file.nat) throw new Error("Unpack hanya bisa di aplikasi Android.");
      var rows = await loadHeads(im);
      if(U.img !== im) return;
      U.rows = rows;
      await loadMaps();
      applyLabels(); uSummary(); uRender();
      U.msec = null;
      if(U.tab === "maps") await showMaps();
    }catch(err){
      U.img = null; U.rows = [];
      showU("File .img tidak bisa dibaca. " + (err && err.message || err), true);
      uiUnpack();
    }
  }
  $("uQ").addEventListener("input", function(){ U.q = this.value; U.shown = 100; uRender(); });
  $("uMore").addEventListener("click", function(){ U.shown += 200; uRender(); });
  $("uPickLbl").addEventListener("click", async function(){
    $("uInfo").hidden = true;
    if(!NATIVE_PICK){ showU("Unpack hanya bisa di aplikasi Android.", true); return; }
    try{
      var r = await Capacitor.Plugins.DatFiles.pickImage();
      if(!r || r.canceled) return;
      await openU(new NativeFile(r.uri, r.name, r.size));
    }catch(err){ showU("File .img tidak bisa dibuka. " + (err && err.message || err), true); }
  });

  /* ----- tab Isi IMG / Lihat maps ----- */
  function mapRows(){ return MAPS && MAPS.length ? MAPS[U.msec].items : []; }
  async function showMaps(){
    await loadMaps();
    var el = $("mList");
    if(!MAPS.length){ el.innerHTML = '<p class="empty">Peta tidak tersedia. File maps.txt tidak ditemukan.</p>'; $("mChips").innerHTML = ""; $("mDesc").textContent = ""; return; }
    if(U.msec === null){ var si = U.img ? mapIndex(U.img.file.name) : -1; U.msec = si >= 0 ? si : 0; }
    var si2 = U.img ? mapIndex(U.img.file.name) : -1;
    $("mChips").innerHTML = MAPS.map(function(s, i){ return '<button type="button" class="chip' + (i === U.msec ? ' on' : '') + '" data-s="' + i + '">' + esc(s.name.replace(/\.img$/, "")) + '</button>'; }).join("");
    var sec = MAPS[U.msec];
    $("mDesc").textContent = sec.name + (sec.desc ? " \u2014 " + sec.desc : "") + (si2 === U.msec ? "  (sesuai dengan image yang dibuka)" : "");
    var q = U.mq.trim().toLowerCase(), can = !!U.img && U.rows.length > 0, html = "";
    sec.items.forEach(function(it, ix){
      if(it.k === "h"){ if(!q) html += '<div class="mh">' + esc(it.d) + '</div>'; return; }
      var badge = it.k === "t" ? "" : it.k === "n2" ? it.a + " / " + it.b : (it.a === it.b ? String(it.a) : it.a + "\u2013" + it.b);
      if(q && (it.d + " " + badge).toLowerCase().indexOf(q) < 0) return;
      html += '<div class="mrow"><div class="mn">' + badge + '</div><div class="md">' + esc(it.d) + '</div>' + (it.k !== "t" && can ? '<button type="button" class="ub" data-ix="' + ix + '">Ekspor</button>' : '') + '</div>';
    });
    el.innerHTML = html || '<p class="empty">Tidak ada yang cocok.</p>';
  }
  function setTab(t){
    U.tab = t; document.body.setAttribute("data-utab", t);
    document.querySelectorAll(".stab").forEach(function(b){ b.classList.toggle("on", b.dataset.t === t); });
    if(t === "maps") showMaps();
  }
  document.querySelectorAll(".stab").forEach(function(b){ b.addEventListener("click", function(){ setTab(b.dataset.t); }); });
  $("mQ").addEventListener("input", function(){ U.mq = this.value; showMaps(); });
  $("mChips").addEventListener("click", function(e){
    var c = e.target.closest(".chip"); if(!c) return;
    U.msec = +c.dataset.s; showMaps();
  });

  /* ----- simpan isi ke Documents/DT-Patcher/Unpack/<nama image> ----- */
  async function runExtract(items, dir, title, quiet){
    var D = Capacitor.Plugins.DatFiles, acc = await D.access();
    if(!acc.granted){
      if(confirm("Aplikasi butuh izin 'Akses semua file' supaya bisa menyimpan hasil di Documents/DT-Patcher. Buka pengaturan sekarang?")) await D.requestAccess();
      throw new Error("Izin belum aktif. Nyalakan izin itu, kembali ke aplikasi, lalu coba lagi.");
    }
    var total = items.reduce(function(a, x){ return a + x.l; }, 0), hd = null, t0 = Date.now();
    if(!quiet){
      sh.hidden = false; $("shT").textContent = title; $("shS").textContent = "Menyalin ke Documents/DT-Patcher/" + dir;
      $("shP").textContent = "0%"; $("shBar").style.width = "0%";
      hd = await D.addListener("progress", function(ev){ $("shP").textContent = ev.p + "%"; $("shBar").style.width = ev.p + "%"; });
    }
    try{
      await D.extractAll({uri:U.img.file.uri, dir:dir, items:items});
    } finally {
      if(hd){ try{ hd.remove(); }catch(e){} }
      if(!quiet) sh.hidden = true;
    }
    return {total:total, secs:((Date.now() - t0) / 1000).toFixed(1).replace(".", ",")};
  }
  async function exportRows(rows, what){
    rows = rows.filter(function(r){ return r && r.s > 0; });
    if(!rows.length){ snack("Tidak ada isi yang bisa disimpan (kosong atau di luar isi image ini).", true); return; }
    var dir = "Unpack/" + uBase(), one = rows.length === 1;
    if(!one){
      var tot = rows.reduce(function(a, r){ return a + r.s; }, 0);
      if(!confirm("Simpan " + rows.length.toLocaleString("id-ID") + " file (" + fmt(tot) + ") ke Documents/DT-Patcher/" + dir + " ?")) return;
    }
    try{
      var r2 = await runExtract(rows.map(function(x){ return {n:x.name, o:x.o, l:x.s}; }), dir, "Ekspor " + what, one);
      snack(one ? "Tersimpan: " + dir + "/" + rows[0].name : rows.length.toLocaleString("id-ID") + " file tersimpan di " + dir + " (" + r2.secs + " dtk)");
    }catch(err){ snack("Gagal menyimpan. " + (err && err.message || err), true); }
  }
  $("uAll").addEventListener("click", async function(){
    if(!U.img) return;
    var rows = U.rows.filter(function(r){ return r.s > 0; });
    if(!rows.length) return;
    var tot = rows.reduce(function(a, r){ return a + r.s; }, 0), dir = "Unpack/" + uBase(), b = $("uAll");
    if(!confirm("Unpack " + rows.length.toLocaleString("id-ID") + " file (" + fmt(tot) + ") ke Documents/DT-Patcher/" + dir + " ?")) return;
    b.disabled = true; $("uResult").hidden = true; $("uInfo").hidden = true;
    try{
      var r = await runExtract(rows.map(function(x){ return {n:x.name, o:x.o, l:x.s}; }), dir, "Unpack " + U.img.file.name, false);
      var res2 = $("uResult"); res2.hidden = false;
      res2.innerHTML = '<p class="ok"><b>Selesai.</b> ' + rows.length.toLocaleString("id-ID") + ' file disimpan di Documents/DT-Patcher/' + esc(dir) + ' (' + fmt(r.total) + ', ' + r.secs + ' dtk).</p>';
    }catch(err){ showU("Gagal unpack. " + (err && err.message || err), true); }
    b.disabled = false;
  });
  $("uList").addEventListener("click", function(e){
    var bt = e.target.closest(".ub"); if(!bt || !U.img) return;
    var row = U.rows[+bt.dataset.i]; if(!row) return;
    exportRows([row], row.name);
  });
  $("mList").addEventListener("click", function(e){
    var bt = e.target.closest(".ub"); if(!bt || !U.img) return;
    var it = mapRows()[+bt.dataset.ix]; if(!it) return;
    var idx = it.k === "n2" ? [it.a, it.b] : [];
    if(it.k === "n"){ for(var i = it.a; i <= it.b && i < U.rows.length; i++) idx.push(i); }
    exportRows(idx.map(function(i){ return U.rows[i]; }), it.d);
  });

  if(APP){
    var gate = $("gate"), D0 = Capacitor.Plugins.DatFiles, tm = null;
    if(D0){
      gate.hidden = false;
      var chk = async function(){
        try{
          var a = await D0.access();
          if(a.granted){ gate.hidden = true; if(tm){ clearInterval(tm); tm = null; } return; }
        }catch(e){}
        gate.hidden = false;
      };
      $("gateBtn").addEventListener("click", async function(){ try{ await D0.requestAccess(); }catch(e){} });
      $("gateSet").addEventListener("click", async function(){ try{ await D0.openSettings(); }catch(e){} });
      chk(); tm = setInterval(chk, 1200);
    }
  }
  ui();
  setupSave();
})();
