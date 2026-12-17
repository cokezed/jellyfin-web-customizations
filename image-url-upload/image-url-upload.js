/**
 * Image URL upload - JavaScript Injector snippet.
 *
 * Adds "Add from URL" to the stock Upload Image dialog (Edit images → +).
 *
 * The server downloads the image itself via POST Items/{id}/RemoteImages/Download,
 * the same call the image search dialog makes. Nothing is saved on your computer and
 * browser CORS rules do not apply.
 *
 * How it hooks in: the dialog keeps its item id and "has changes" flag private, so we
 * submit the stock form with a stand-in file and swap ApiClient.uploadItemImage for that
 * one synchronous call. That gives us the right item, and when our download succeeds the
 * stock code closes the dialog and refreshes Edit images.
 *
 * Console check: window.__JF_IMAGE_URL_UPLOAD__ === 1
 */
(function () {
  "use strict";

  if (window.__JF_IMAGE_URL_UPLOAD__ === 1) return;
  window.__JF_IMAGE_URL_UPLOAD__ = 1;

  var FORM_HTML =
    '<h2 style="margin:0 0 .5em;">Add from URL</h2>' +
    '<div class="inputContainer">' +
    '<input is="emby-input" type="url" class="jf-image-url-input" label="Image URL"' +
    ' placeholder="https://" autocomplete="off" required />' +
    "</div>" +
    '<div class="selectContainer">' +
    '<select is="emby-select" class="jf-image-url-type"></select>' +
    "</div>" +
    '<div class="jf-image-url-error fieldDescription" role="alert"' +
    ' style="display:none;color:#e57373;margin-bottom:1em;"></div>' +
    '<button is="emby-button" type="submit" class="raised button-submit block">' +
    "<span>Add from URL</span>" +
    "</button>";

  /** Set a property, returning a function that puts things back as they were. */
  function override(obj, name, value) {
    var own = Object.getOwnPropertyDescriptor(obj, name);
    Object.defineProperty(obj, name, {
      value: value,
      configurable: true,
      writable: true,
    });
    return function () {
      if (own) Object.defineProperty(obj, name, own);
      else delete obj[name];
    };
  }

  /**
   * Submit the stock form with a stand-in file and intercept the upload.
   * Returns { api, itemId, resolve }, or null if the stock dialog did not cooperate.
   *
   * The stand-in is a plain object, not a File, so if the interception ever misses, the
   * stock upload fails instead of replacing artwork with junk.
   */
  function captureUpload(stockForm, imageType) {
    var fileInput = stockForm.querySelector("#uploadImage");
    var typeSelect = stockForm.querySelector("#selectImageType");
    var api = window.ApiClient;
    if (!fileInput || !typeSelect || !api || !api.uploadItemImage) return null;

    var captured = null;
    var standIn = { name: "image-url", type: "image/png" };
    var hook = function (itemId) {
      var client = this;
      return new Promise(function (resolve) {
        captured = { api: client, itemId: itemId, resolve: resolve };
      });
    };

    var stockType = typeSelect.value;
    var undo = [];
    try {
      undo.push(override(fileInput, "files", [standIn]));
      // The dialog tries to preview the file; there is nothing to read.
      undo.push(
        override(FileReader.prototype, "readAsDataURL", function () {}),
      );
      // Prototype too, in case the dialog uses another ApiClient instance.
      undo.push(override(Object.getPrototypeOf(api), "uploadItemImage", hook));
      undo.push(override(api, "uploadItemImage", hook));

      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      typeSelect.value = imageType;
      stockForm.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    } finally {
      while (undo.length) undo.pop()();
      typeSelect.value = stockType;
    }
    return captured;
  }

  function hideSpinner() {
    if (window.Loading && window.Loading.hide) window.Loading.hide();
  }

  function parseUrl(text) {
    try {
      var url = new URL(text);
      return /^https?:$/.test(url.protocol) ? url.href : "";
    } catch (e) {
      return "";
    }
  }

  function enhance(stockForm) {
    if (stockForm.dataset.jfImageUrl) return;
    var stockType = stockForm.querySelector("#selectImageType");
    if (!stockType) return;
    stockForm.dataset.jfImageUrl = "1";

    var form = document.createElement("form");
    form.className = "jf-image-url-form";
    form.noValidate = true;
    form.style.margin = "1.5em 0";
    form.innerHTML = FORM_HTML;

    var input = form.querySelector(".jf-image-url-input");
    var type = form.querySelector(".jf-image-url-type");
    var error = form.querySelector(".jf-image-url-error");
    var button = form.querySelector("button");

    // Reuse the stock options so the labels stay translated.
    type.setAttribute("label", stockType.getAttribute("label") || "Image type");
    for (var i = 0; i < stockType.options.length; i++) {
      if (stockType.options[i].value === "None") continue;
      type.appendChild(stockType.options[i].cloneNode(true));
    }
    type.value = stockType.value;
    if (!type.value) type.value = "Primary";

    function showError(message) {
      error.textContent = message;
      error.style.display = message ? "" : "none";
    }

    function fail(message) {
      hideSpinner();
      button.disabled = false;
      showError(message);
      // Drop the stand-in: hand the stock form back whatever file it really has.
      var fileInput = stockForm.querySelector("#uploadImage");
      if (fileInput) {
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (button.disabled) return;
      showError("");

      var imageUrl = parseUrl(input.value.trim());
      if (!imageUrl) {
        showError("Enter a full image URL starting with http:// or https://");
        return;
      }

      button.disabled = true;
      var upload = captureUpload(stockForm, type.value);
      if (!upload) {
        fail("This Jellyfin version's upload dialog isn't supported.");
        return;
      }

      Promise.resolve()
        .then(function () {
          return upload.api.downloadRemoteImage({
            itemId: upload.itemId,
            Type: type.value,
            ImageUrl: imageUrl,
          });
        })
        .then(
          function () {
            // Dialog may have been closed while the server was downloading.
            if (document.body.contains(stockForm)) upload.resolve();
          },
          function (err) {
            console.error("[image-url-upload]", err);
            if (!document.body.contains(stockForm)) return;
            var status = err && err.status;
            fail(
              status === 401 || status === 403
                ? "Only administrators can add images from a URL."
                : "The server couldn't add that image. Check that the link opens" +
                    " the image itself, not a web page, and that the site allows" +
                    " direct downloads.",
            );
          },
        );
    });

    stockForm.parentNode.insertBefore(form, stockForm);
  }

  function scan() {
    var forms = document.querySelectorAll(".dialog .uploadItemImageForm");
    for (var i = 0; i < forms.length; i++) enhance(forms[i]);
  }

  function main() {
    if (!document.body) {
      setTimeout(main, 500);
      return;
    }
    new MutationObserver(scan).observe(document.body, {
      childList: true,
      subtree: true,
    });
    scan();
  }

  main();
})();
