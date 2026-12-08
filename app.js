// Send a request to the back end through the front-end server.
async function api(path, method = "GET", body) {
  const options = {
    method,
    credentials: "same-origin"
  };

  if (body !== undefined) {
    options.headers = {
      "Content-Type": "application/json"
    };

    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "The request failed.");
  }

  return data;
}

const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");

// Create an account when the Register form is submitted.
if (registerForm) {
  registerForm.addEventListener("submit", async event => {
    event.preventDefault();

    const fields = new FormData(registerForm);

    if (fields.get("password") !== fields.get("confirm")) {
      message.textContent = "Passwords do not match.";
      return;
    }

    message.textContent = "Creating account...";

    try {
      const result = await api("/api/register", "POST", {
        username: fields.get("username"),
        email: fields.get("email"),
        password: fields.get("password")
      });

      message.textContent = result.message;
      registerForm.reset();
    } catch (error) {
      message.textContent = error.message;
    }
  });
}

// Sign in when the Login form is submitted.
if (loginForm) {
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    const fields = new FormData(loginForm);
    message.textContent = "Logging in...";

    try {
      await api("/api/login", "POST", {
        username: fields.get("username"),
        password: fields.get("password")
      });

      window.location.href = "/";
    } catch (error) {
      message.textContent = error.message;
    }
  });
}

const accountStatus = document.getElementById("accountStatus");
const logoutButton = document.getElementById("logoutButton");

// Ask the server whether this browser is signed in.
if (accountStatus) {
  api("/api/me")
    .then(user => {
      accountStatus.textContent = user.emailVerified
        ? `Signed in as ${user.username} · NJIT email verified`
        : `Signed in as ${user.username} · NJIT email unverified`;

      logoutButton.hidden = false;
    })
    .catch(error => {
      accountStatus.textContent =
        error.message === "Not signed in."
          ? "You are not signed in."
          : error.message;
    });
}

// End the session when Log out is clicked.
if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    try {
      await api("/api/logout", "POST");
      window.location.reload();
    } catch (error) {
      accountStatus.textContent = error.message;
    }
  });
}
const verifyEmailButton = document.getElementById("verifyEmailButton");

if (verifyEmailButton) {
  const token = window.location.hash.slice(1);
  window.history.replaceState(null, "", window.location.pathname);

  if (/^[a-f0-9]{64}$/.test(token)) {
    verifyEmailButton.disabled = false;

    verifyEmailButton.addEventListener("click", async () => {
      verifyEmailButton.disabled = true;

      try {
        const result = await api("/api/verify-email", "POST", { token });
        message.textContent = result.message;
      } catch (error) {
        message.textContent = error.message;
        verifyEmailButton.disabled = false;
      }
    });
  } else {
    message.textContent = "Open the full link from your verification email.";
  }
}

// Render up-to-date facility data on the home page.
const facilitySearch = document.getElementById("facilitySearch");

if (facilitySearch) {
  const facilityResults = document.getElementById("facilityResults");
  const facilityMessage = document.getElementById("facilityMessage");
  const updatedTime = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short"
  });
  let latestRequest = 0;

  function addText(parent, tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  function clockHour(hour) {
    return (hour % 12 || 12) + (hour < 12 ? " a.m." : " p.m.");
  }

  async function refreshFacilities() {
    const requestId = ++latestRequest;
    const fields = new FormData(facilitySearch);
    const query = new URLSearchParams({
      q: fields.get("q"),
      category: fields.get("category"),
      favorites: fields.has("favorites") ? "1" : "0"
    });

    try {
      const data = await api("/api/facilities?" + query);
      if (requestId !== latestRequest) return;

      facilityResults.replaceChildren();
      if (data.facilities.length === 0) {
        addText(facilityResults, "p", "No facilities match. Change the search or filters.");
      }

      for (const facility of data.facilities) {
        const card = document.createElement("article");
        facilityResults.append(card);
        addText(card, "h3", facility.name);
        addText(card, "p", facility.category);

        if (facility.current) {
          const current = facility.current;
          addText(card, "p", "Estimated crowd: " + current.label, current.label.toLowerCase());
          addText(card, "p", "30-minute average: " + current.average.toFixed(1) + " / 3 (" + current.reportCount + " reports)");
          addText(card, "p", "Last report: " + updatedTime.format(new Date(current.lastReportAt)));
        } else {
          addText(card, "p", "Data unavailable. No reports in the last 30 minutes.");
        }

        if (facility.busiest) {
          const start = facility.busiest.hour;
          addText(card, "p", "Busiest observed hour: " + clockHour(start) + " to " + clockHour((start + 1) % 24) +
            " Eastern (" + facility.busiest.count + " reports this week)");
        } else {
          addText(card, "p", "Busiest hour: not enough report history yet.");
        }

        if (data.signedIn) {
          const favorite = addText(card, "button", facility.favorite ? "Remove favorite" : "Add favorite");
          favorite.type = "button";
          favorite.addEventListener("click", async () => {
            favorite.disabled = true;
            try {
              const result = await api("/api/favorites", "POST", {
                facilityId: facility.id,
                favorite: !facility.favorite
              });
              facilityMessage.textContent = result.message;
              await refreshFacilities();
            } catch (error) {
              facilityMessage.textContent = error.message;
            } finally {
              favorite.disabled = false;
            }
          });
        }

        if (!data.signedIn) {
          addText(card, "p", "Sign in to report or save a favorite.");
          continue;
        }

        const form = document.createElement("form");
        const label = addText(form, "label", "Current crowd level");
        const choice = document.createElement("select");
        for (const [value, name] of [[1, "Quiet"], [2, "Moderate"], [3, "Busy"]]) {
          const option = addText(choice, "option", name);
          option.value = value;
        }
        label.append(choice);
        const submit = addText(form, "button", "Submit crowd report");
        submit.type = "submit";
        card.append(form);

        form.addEventListener("submit", async event => {
          event.preventDefault();
          submit.disabled = true;
          try {
            const result = await api("/api/reports", "POST", {
              facilityId: facility.id,
              level: Number(choice.value)
            });
            facilityMessage.textContent = result.message;
            await refreshFacilities();
          } catch (error) {
            facilityMessage.textContent = error.message;
          } finally {
            submit.disabled = false;
          }
        });
      }
    } catch (error) {
      if (requestId === latestRequest) facilityMessage.textContent = error.message;
    }
  }

  facilitySearch.addEventListener("submit", event => {
    event.preventDefault();
    facilityMessage.textContent = "";
    refreshFacilities();
  });

  refreshFacilities();
}
