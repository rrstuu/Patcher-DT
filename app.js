(function(){
  "use strict";
  try{var P=window.Capacitor&&Capacitor.Plugins;if(P&&P.StatusBar){P.StatusBar.setBackgroundColor({color:"#0b1511"});P.StatusBar.setStyle({style:"DARK"})}}catch(e){}
  var $ = function(id){return document.getElementById(id)};
  var ALIGN = 0x800;
  var img = null;          // {file, n, ents:[{o,s}], headerEnd, trailerOff, lastOff}
  var items = [];          // {file, idx, use, status, ok}
  var resultUrl = null;
  var APP = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  function fmt(n){
    if(n==null) return "-";
    return n.toLocaleString("id-ID") + " B";
  }
  function esc(s){
    var d=document.createElement("div"); d.textContent=s; return d.innerHTML;
  }
  function readSlice(file, a, b){
    return file.slice(a,b).arrayBuffer();
  }

  /* ---------- baca dt06.img ---------- */
  var fh = null, FS = !!window.showOpenFilePicker, overOK = false;
  function writeTo(h, blob){
    return h.createWritable().then(async function(w){
      try{ await w.write(blob); await w.close(); }
      catch(e){ try{ await w.abort(); }catch(_){} throw e; }
    });
  }
  function setupSave(){
    $("openFs").hidden = !FS;
    $("pickTxt").textContent = FS ? "atau pilih tanpa simpan langsung" : "Pilih file .img";
    $("fsNote").textContent = FS
      ? "Tombol di atas menimpa file image asli secara langsung. Simpan salinan image asli lebih dulu."
      : (APP ? "Hasil disimpan sebagai file baru di Documents/DT-Patcher/. Image asli tidak diubah." : "Browser ini tidak bisa menulis langsung ke file asli, jadi hasil diunduh sebagai file baru.");
    if(img) refresh();
  }
  $("openFs").addEventListener("click", async function(){
    try{
      var hs = await window.showOpenFilePicker({multiple:false});
      fh = hs[0]; setupSave(); await loadImg(await fh.getFile());
    }catch(err){ if(err && err.name !== "AbortError") alert("Image tidak bisa dibuka: " + err.message); }
  });
  $("imgInput").addEventListener("change", function(e){ fh = null; setupSave(); loadImg(e.target.files[0]); });
  async function loadImg(f){
    var info = $("imgInfo");
    img = null; refresh();
    if(!f){ info.hidden = true; return; }
    info.hidden = false;
    try{
      var head = new DataView(await readSlice(f,0,8));
      var magic = String.fromCharCode(head.getUint8(0),head.getUint8(1),head.getUint8(2));
      if(magic !== "AFS" || head.getUint8(3) !== 0) throw new Error("File ini bukan image game yang valid (penanda AFS tidak ditemukan).");
      var n = head.getUint32(4,true);
      if(n < 1 || n > 100000) throw new Error("Jumlah file di dalam image tidak wajar: " + n);
      var tocEnd = 8 + 8*n + 8;
      var toc = new DataView(await readSlice(f,0,tocEnd));
      var ents = [];
      for(var i=0;i<n;i++) ents.push({o:toc.getUint32(8+8*i,true), s:toc.getUint32(12+8*i,true)});
      var headerEnd = ents[0].o;
      if(headerEnd < tocEnd) throw new Error("Struktur image rusak (posisi data pertama tidak valid).");
      var trailerOff = toc.getUint32(8+8*n,true);
      img = {file:f, n:n, ents:ents, headerEnd:headerEnd, trailerOff:trailerOff};
      info.className = "info ok";
      info.textContent = f.name + " \u2022 " + fmt(f.size) + " \u2022 berisi " + n.toLocaleString("id-ID") + " file" + (fh ? " \u2022 akan disimpan langsung ke file ini" : "");
    }catch(err){
      info.className = "info bad";
      info.textContent = "Image tidak bisa dibaca. " + err.message;
    }
    refresh();
  }

  /* ---------- baca file .bin ---------- */
  $("binInput").addEventListener("change", async function(e){
    var files = Array.prototype.slice.call(e.target.files);
    var info = $("binInfo");
    items = [];
    if(!files.length){ info.hidden = true; refresh(); return; }
    info.hidden = false;
    info.className = "info";
    info.textContent = files.length + " file .bin dipilih.";
    for(var k=0;k<files.length;k++){
      var f = files[k];
      var m = f.name.match(/unnamed[\s_-]*(\d+)/i) || f.name.match(/(\d+)/);
      var it = {file:f, idx: m ? parseInt(m[1],10) : -1, use:true, wesys:false, order:k};
      try{
        var b = new Uint8Array(await readSlice(f,0,16));
        it.wesys = String.fromCharCode(b[3],b[4],b[5],b[6],b[7]) === "WESYS";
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

      var td4 = document.createElement("td");
      td4.className = "num";
      td4.textContent = (img && inRange) ? (img.ents[it.idx].s === 0 ? "kosong" : fmt(img.ents[it.idx].s)) : "-";
      tr.appendChild(td4);

      var td5 = document.createElement("td");
      td5.className = "num"; td5.textContent = fmt(it.file.size); tr.appendChild(td5);

      var td6 = document.createElement("td");
      var st = [];
      if(!inRange && img) st.push('<span class="bad">Nomor tidak ada di image</span>');
      else if(it.wesys) st.push('<span class="ok">Format valid (WESYS)</span>');
      else st.push('<span class="bad">Format tidak dikenali</span>');
      if(img && inRange && img.ents[it.idx].s === 0) st.push("Slot kosong, akan diisi");
      if(!it.use) st.push("Tidak dipakai");
      td6.innerHTML = st.join(", "); tr.appendChild(td6);

      ["Pakai","File","Nomor tujuan","Ukuran di image","Ukuran file .bin","Status"].forEach(function(l,i){tr.children[i].setAttribute("data-l",l)});
      rows.appendChild(tr);
    });

    var note = $("dupNote");
    var anyDupGroup = items.some(function(it){
      return items.some(function(o){return o!==it && o.idx===it.idx});
    });
    if(anyDupGroup){
      note.hidden = false;
      note.textContent = "Beberapa file memiliki nomor tujuan yang sama. Hanya satu file per nomor yang boleh dipakai, dan yang dipilih otomatis adalah file yang terakhir diubah. Centang file lain untuk menggantinya.";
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
      ? usable.length + " file akan dipasang ke nomor: " + usable.map(function(it){return it.idx}).sort(function(a,b){return a-b}).join(", ") + "."
      : "Belum ada file yang bisa dipasang. Periksa nomor tujuan dan centang di daftar.";
    clearResult();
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
        if(size){ parts.push(src); }
        pos += size;
        var pad = (ALIGN - (pos % ALIGN)) % ALIGN;
        if(pad){ parts.push(zeros.subarray(0,pad)); pos += pad; }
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
      var blob = new Blob(parts, {type:"application/octet-stream"});
      var keys = Object.keys(repl).map(Number).sort(function(a,b){return a-b});
      if(fh){
        if(!overOK){
          if(!confirm("File " + img.file.name + " akan ditimpa dengan hasil tempelan dan tidak bisa dikembalikan. Lanjutkan?")){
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
        res.innerHTML = '<p class="ok"><b>Tersimpan</b> langsung ke ' + esc(nm) + " (" + fmt(sz) + "). " + keys.length + " file dipasang. Anda bisa memilih file .bin berikutnya.</p>";
        res.hidden = false;
        return;
      }
      if(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()){
        var D = Capacitor.Plugins.DatFiles, acc = await D.access();
        if(!acc.granted){
          if(confirm("Agar hasil bisa disimpan di Documents/DT-Patcher, izin 'Akses semua file' perlu diaktifkan untuk aplikasi ini. Buka pengaturan sekarang?")) await D.requestAccess();
          throw new Error("Izin 'Akses semua file' belum aktif. Aktifkan izin itu, kembali ke aplikasi, lalu tekan tombol Buat lagi.");
        }
        var CH = 3*524288, path = img.file.name, kept = "";
        if((await D.stat({path:path})).exists){
          var d = new Date(), p2 = function(n){return String(n).padStart(2,"0")};
          kept = path.replace(/(\.[^.]*)?$/, function(x){return "_" + d.getFullYear() + p2(d.getMonth()+1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + (x||"")});
          await D.copy({from:path, to:kept});
        }
        fill.style.width = "0%";
        if(!blob.size) await D.write({path:path, data:"", append:false});
        for(var o=0; o<blob.size; o+=CH){
          var u8 = new Uint8Array(await blob.slice(o, o+CH).arrayBuffer()), bin = "";
          for(var q=0; q<u8.length; q+=0x8000) bin += String.fromCharCode.apply(null, u8.subarray(q, q+0x8000));
          await D.write({path:path, data:btoa(bin), append:o>0});
          fill.style.width = Math.round(Math.min(o+CH, blob.size)/blob.size*100) + "%";
        }
        res.innerHTML = '<p class="ok"><b>Tersimpan</b> di Documents/DT-Patcher/' + esc(img.file.name) + " (" + fmt(blob.size) + "). " + keys.length + " file dipasang.</p>" + (kept ? '<p class="small">Versi sebelumnya dengan nama yang sama disimpan sebagai ' + esc(kept) + ".</p>" : "");
        res.hidden = false; btn.disabled = false;
        return;
      }
      resultUrl = URL.createObjectURL(blob);
      res.innerHTML =
        '<p class="ok"><b>Selesai.</b> Ukuran ' + fmt(blob.size) + ". " + keys.length + " file berhasil dipasang.</p>" +
        '<a id="dl" href="' + resultUrl + '" download="' + esc(img.file.name) + '">Simpan ' + esc(img.file.name) + '</a>' +
        '<p class="small">Jika unduhan tidak mulai, tekan dan tahan tautan di atas, lalu pilih simpan tautan.</p>' +
        (window.showSaveFilePicker ? '<button type="button" class="go" id="saveAs" style="margin-top:10px">Simpan sebagai...</button>' : '');
      res.hidden = false;
      if(window.showSaveFilePicker) $("saveAs").addEventListener("click", async function(){
        try{
          var h = await window.showSaveFilePicker({suggestedName: img.file.name});
          await writeTo(h, blob);
          $("saveAs").textContent = "Tersimpan di lokasi pilihan Anda";
        }catch(err){ if(err && err.name !== "AbortError") alert("Gagal menyimpan: " + err.message); }
      });
    }catch(err){
      res.innerHTML = '<p class="bad">Gagal membuat image: ' + esc(err.message) + '</p>';
      res.hidden = false;
    }
    btn.disabled = false;
  });
  setupSave();
})();
