use laravel::mail::{Mailable, Message};

use crate::models::INVITATION_DAYS;

pub struct InvitationEmail {
    pub workspace_name: String,
    pub invited_by_name: String,
    pub role: String,
    pub url: String,
}

impl Mailable for InvitationEmail {
    fn build(&self) -> laravel::Result<Message> {
        let body = format!(
            "{} invited you to join {} on Denrei as {}.\n\nAccept the invitation: {}\n\nThe link works for {} days.",
            self.invited_by_name, self.workspace_name, self.role, self.url, INVITATION_DAYS
        );

        Ok(Message::new()
            .subject(format!("Join {} on Denrei", self.workspace_name))
            .text(body))
    }
}
