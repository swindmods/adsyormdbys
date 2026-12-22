/*!
 * Kurye Görsel Editör — UndoRedoManager.js
 * Eylem tabanlı geri al / yinele. Her eylem (ekle, sil, taşı, özellik değiştir,
 * sayfayı sıfırla) DesignModel tarafından tersine çevrilebilir biçimde üretilir.
 * Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  function UndoRedoManager(model, onChange) {
    this.model = model;
    this.onChange = onChange || function () {};
    this.undoStack = [];
    this.redoStack = [];
    this.max = 300;
    this.lastTime = 0;
  }

  // Eylem model üzerinde ZATEN uygulanmış olarak kaydedilir.
  UndoRedoManager.prototype.record = function (action) {
    if (!action) return;
    var now = Date.now();
    var top = this.undoStack[this.undoStack.length - 1];
    // Aynı özelliğin art arda (kaydırıcı / yazma) değişimini tek adıma birleştir
    if (top && top.type === "update" && action.type === "update" && top.key === action.key &&
      now - this.lastTime < 900 && sameProps(top.changes, action.changes) && !this.redoStack.length) {
      Object.keys(action.changes).forEach(function (p) { top.changes[p][1] = action.changes[p][1]; });
      this.lastTime = now;
      this.onChange("record", top);
      return;
    }
    this.undoStack.push(action);
    if (this.undoStack.length > this.max) this.undoStack.shift();
    this.redoStack = [];
    this.lastTime = now;
    this.onChange("record", action);
  };

  function sameProps(a, b) {
    var ka = Object.keys(a).sort().join(","), kb = Object.keys(b).sort().join(",");
    return ka === kb;
  }

  UndoRedoManager.prototype.canUndo = function () { return this.undoStack.length > 0; };
  UndoRedoManager.prototype.canRedo = function () { return this.redoStack.length > 0; };

  UndoRedoManager.prototype.undo = function () {
    var a = this.undoStack.pop();
    if (!a) return null;
    this.model.applyAction(a, true);
    this.redoStack.push(a);
    this.lastTime = 0;
    this.onChange("undo", a);
    return a;
  };

  UndoRedoManager.prototype.redo = function () {
    var a = this.redoStack.pop();
    if (!a) return null;
    this.model.applyAction(a, false);
    this.undoStack.push(a);
    this.lastTime = 0;
    this.onChange("redo", a);
    return a;
  };

  UndoRedoManager.prototype.clear = function () {
    this.undoStack = []; this.redoStack = []; this.lastTime = 0;
    this.onChange("clear", null);
  };

  KV.UndoRedoManager = UndoRedoManager;
})();
