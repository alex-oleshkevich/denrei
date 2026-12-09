use laravel::mail::{Mailable, Message};
use laravel::view::{data, view};

use crate::models::INVITATION_DAYS;

pub struct InvitationEmail {
    pub workspace_name: String,
    pub invited_by_name: String,
    pub role: String,
    pub url: String,
}

impl Mailable for InvitationEmail {
    fn build(&self) -> laravel::Result<Message> {
        Ok(Message::new()
            .subject(format!("Join {} on Denrei", self.workspace_name))
            .view(view(
                "mail.invitation-email",
                data! {
                    workspace_name => self.workspace_name,
                    invited_by_name => self.invited_by_name,
                    role => self.role,
                    url => self.url,
                    invitation_days => INVITATION_DAYS,
                },
            )))
    }
}
